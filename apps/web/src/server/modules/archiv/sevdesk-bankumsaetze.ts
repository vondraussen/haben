import { mapSevBankumsaetze, SevdeskApiError, type SevCheckAccount, type SevCheckAccountTransaction, type SevdeskClient } from "@haben/import";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/** Je Einfügen höchstens so viele Zeilen; Postgres erlaubt 65535 Parameter je Anweisung */
const BATCH = 500;

/*
 * Alle Bankumsätze aus sevDesk ins Archiv (#472), auch die ohne Zuordnung zu einem Beleg: offene, private und
 * Umbuchungen zwischen eigenen Konten. Haben bucht sie nicht und nimmt sie nicht in den Bankabgleich; sie belegen die
 * Bankhistorie vor dem Wechsel. Jeder Umsatz kommt einmal an (Kennung in sevDesk), die Antwort bleibt unverändert.
 */
export async function importSevdeskBankTransactions(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  try {
    const accounts: SevCheckAccount[] = [];
    for await (const account of client.checkAccounts()) accounts.push(account);
    const transactions: SevCheckAccountTransaction[] = [];
    for await (const t of client.checkAccountTransactions()) transactions.push(t);
    const raw = new Map(transactions.map((t) => [String(t.id), t as Record<string, unknown>]));
    const rows = mapSevBankumsaetze(transactions, accounts).map((z) => ({ ...z, importId, source: "sevdesk" as const, raw: raw.get(z.externalId)! }));
    let imported = 0;
    await withActor(actor, async (tx) => {
      for (let i = 0; i < rows.length; i += BATCH) {
        const inserted = await tx
          .insert(schema.legacyBankTransactions)
          .values(rows.slice(i, i + BATCH))
          .onConflictDoNothing({ target: [schema.legacyBankTransactions.source, schema.legacyBankTransactions.externalId] })
          .returning({ id: schema.legacyBankTransactions.id });
        imported += inserted.length;
      }
    });
    progress.sevdeskBank = { imported, known: rows.length - imported, accounts: new Set(rows.map((r) => r.accountId)).size };
  } catch (error) {
    if (signal.aborted || (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))) throw error;
    // Kennt sevDesk den Endpunkt nicht, fehlen die Umsätze wie bei den Einzelzahlungen still; das ist kein Fehler des Abrufs
    if (error instanceof SevdeskApiError && error.status === 404) return;
    progress.failed.push({ lexofficeId: "bank", number: "Bankumsätze", message: `Bankumsätze nicht abgerufen: ${progressMessage(error)}` });
  }
}
