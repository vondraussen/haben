import { PERSONENKONTO_LABEL, personenkontoProblem, type PersonenkontoRolle } from "@haben/core";
import { mapSevPersonenkonten, SevdeskApiError, type SevAccountingContact, type SevdeskClient } from "@haben/import";
import { eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * DATEV-Personenkonten aus sevDesk an die übernommenen Kontakte (#472): Debitor und Kreditor wie in sevDesk, damit ein
 * DATEV-Export aus Haben zum alten Stand passt. Haben setzt eine Nummer nur, wo der Kontakt noch keine hat und keine andere
 * Stelle sie belegt (anderer Kontakt, früherer Stand eines Kontakts, schon exportiert); sonst bleibt alles, wie es ist, und
 * der Abruf nennt den Fall.
 */

const COLUMN = { debitor: "debitor_nr", kreditor: "kreditor_nr" } as const;

/** Kontakt, der die Nummer schon trägt, trug oder mit ihr exportiert wurde; null = frei */
async function belegtVon(tx: Tx, rolle: PersonenkontoRolle, nr: number, contactId: string): Promise<string | null> {
  const column = sql.raw(COLUMN[rolle]);
  const [row] = await tx.execute<{ name: string }>(sql`
    select c.name from contacts c where c.id <> ${contactId} and (c.${column} = ${nr}
      or exists (select 1 from contact_versions v where v.contact_id = c.id and (v.data->>${COLUMN[rolle]})::int = ${nr})
      or exists (select 1 from datev_personenkonten p where p.contact_id = c.id and p.rolle = ${rolle} and p.nummer = ${nr}))
    limit 1`);
  return row?.name ?? null;
}

export async function importSevdeskPersonenkonten(actor: string, client: SevdeskClient, progress: LexofficeImportProgress, signal: AbortSignal): Promise<void> {
  try {
    const entries: SevAccountingContact[] = [];
    for await (const e of client.accountingContacts()) entries.push(e);
    const { konten, ohneKontakt } = mapSevPersonenkonten(entries);
    const counts = { uebernommen: 0, vorhanden: 0, abweichend: 0, ohneKontakt };
    await withActor(actor, async (tx) => {
      // Wie bei der Vergabe (personenkonten-vergabe.ts): gleichzeitige Vergaben hintereinander
      await tx.select({ id: schema.company.id }).from(schema.company).where(eq(schema.company.id, 1)).for("update");
      for (const konto of konten) {
        const [contact] = await tx
          .select({ id: schema.contacts.id, name: schema.contacts.name, debitorNr: schema.contacts.debitorNr, kreditorNr: schema.contacts.kreditorNr })
          .from(schema.contacts)
          .where(eq(schema.contacts.sevdeskId, konto.sevdeskId));
        if (!contact) continue;
        for (const rolle of ["debitor", "kreditor"] as const) {
          const nr = konto[rolle];
          if (nr === null) continue;
          const label = PERSONENKONTO_LABEL[rolle];
          const current = rolle === "debitor" ? contact.debitorNr : contact.kreditorNr;
          const hinweis = (message: string) => {
            counts.abweichend += 1;
            progress.failed.push({ lexofficeId: `personenkonto/${konto.sevdeskId}/${rolle}`, number: contact.name, message });
          };
          if (current === nr) counts.vorhanden += 1;
          else if (current !== null) hinweis(`${label} ${nr} aus sevDesk nicht übernommen: Der Kontakt hat in Haben schon ${current}.`);
          else if (personenkontoProblem(rolle, nr)) hinweis(`${label} ${nr} aus sevDesk nicht übernommen: ${personenkontoProblem(rolle, nr)}.`);
          else {
            const andere = await belegtVon(tx, rolle, nr, contact.id);
            if (andere) hinweis(`${label} ${nr} aus sevDesk nicht übernommen: Die Nummer gehört in Haben zu ${andere}.`);
            else {
              await tx
                .update(schema.contacts)
                .set(rolle === "debitor" ? { debitorNr: nr } : { kreditorNr: nr })
                .where(eq(schema.contacts.id, contact.id));
              counts.uebernommen += 1;
            }
          }
        }
      }
    });
    progress.sevdeskPersonenkonten = counts;
  } catch (error) {
    if (signal.aborted || (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))) throw error;
    progress.failed.push({ lexofficeId: "personenkonten", number: "Debitoren und Kreditoren", message: `Nicht abgerufen: ${progressMessage(error)}` });
  }
}
