import { SEV_UMSATZ_STATUS } from "@haben/import";
import { and, asc, between, sql } from "drizzle-orm";
import { LEGACY_SOURCE } from "../../../lib/altbestand.ts";
import { db, schema } from "../../db/index.ts";
import { csv, money } from "./csv.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { yearEnd, yearStart } from "./jahr.ts";

const l = schema.legacyBankTransactions;

/**
 * Ein Umsatz der bisherigen Buchhaltung, dessen Konto Haben selbst führt und für dessen Tag Haben schon Umsätze hat: Er
 * steht unter bank/ aus Haben und kommt nicht ein zweites Mal ins Archiv (#472). Das Konto erkennt Haben an der IBAN,
 * PayPal am Zahlungsdienstleister. Ab dem ersten Umsatz in Haben gilt nur Haben, davor nur die bisherige Buchhaltung;
 * so gibt es keinen Tag aus beiden Quellen und keinen Vergleich von Verwendungszwecken, die Banken je Weg anders liefern.
 */
export const inHabenGefuehrt = sql<boolean>`exists (
  select 1 from bank_accounts a join bank_transactions t on t.bank_account_id = a.id
  where a.excluded_at is null and t.booking_date <= ${l.date}
    and ((${l.accountIban} is not null and a.iban = ${l.accountIban}) or (${l.accountKind} = 'paypal' and a.provider = 'paypal')))`;

/** Bankumsätze der bisherigen Buchhaltung im Jahr, ohne die Tage, die Haben selbst führt (`lexoffice/bankumsaetze.csv` wie die übrigen Dateien des Altbestands) */
export async function legacyBankFile(year: number): Promise<ArchiveFile | null> {
  const rows = await db
    .select()
    .from(l)
    .where(and(between(l.date, yearStart(year), yearEnd(year)), sql`not ${inHabenGefuehrt}`))
    .orderBy(asc(l.accountId), asc(l.date), asc(l.externalId));
  if (rows.length === 0) return null;
  return {
    path: "lexoffice/bankumsaetze.csv",
    content: csv(
      [
        "Datum",
        "Konto",
        "IBAN",
        "Betrag",
        "Währung",
        "Gegenseite",
        "Gegen-IBAN",
        "Verwendungszweck",
        "Status",
        "Umbuchung mit Umsatz-ID",
        "Umsatz-ID",
        "Konto-ID",
        "Quelle",
        "Abgerufen am",
      ],
      rows.map((r) => [
        r.date,
        r.accountName ?? "",
        r.accountIban ?? "",
        money(r.amount),
        r.currency,
        r.counterpartyName ?? "",
        r.counterpartyIban ?? "",
        r.purpose ?? "",
        SEV_UMSATZ_STATUS[r.status] ?? r.status,
        r.transferId ?? "",
        r.externalId,
        r.accountId,
        LEGACY_SOURCE[r.source].name,
        r.createdAt.toISOString(),
      ]),
    ),
    compress: true,
  };
}
