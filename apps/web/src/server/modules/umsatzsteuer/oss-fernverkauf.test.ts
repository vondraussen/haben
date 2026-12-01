import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Fernverkauf an eine Privatperson in Spanien mit OSS (§ 3c, § 18j UStG): Endpreis 121,00 € brutto bei 21 % sind 100,00 €
 * Netto und 21,00 € Steuer des Bestimmungslandes. Journal, Voranmeldung (nur Kz 45), ZM und Abgleich in SKR03 und SKR04,
 * bei Soll und Ist, dazu Storno und die Sperren des Festschreibens.
 */

function dkbCsv(rows: string[][]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  return new TextEncoder().encode(`${header + columns + rows.map((r) => r.map((c) => `"${c}"`).join(";")).join("\n")}\n`);
}

const KONTEN = {
  SKR03: { forderungen: "1400", erloese: "8320", steuer: "1767" },
  SKR04: { forderungen: "1200", erloese: "4320", steuer: "3817" },
} as const;

describe.skipIf(!testDatabaseUrl)("OSS-Fernverkauf (Postgres)", () => {
  let figures: typeof import("./vat-figures.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let bank: typeof import("../bank/index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    figures = await import("./vat-figures.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    bank = await import("../bank/index.ts");
    reports = await import("../auswertungen/reports.ts");
    datev = await import("../auswertungen/datev-export.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false) {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries,
      journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices, invoice_number_counters, contact_versions, contacts,
      vat_returns, zm_submissions, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
              kleinunternehmer, datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE136695976', 'BY',
              'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, ${kleinunternehmer}, '1001', '10001')`;
  }

  async function draft(
    options: { country?: string; postalCode?: string; rate?: number; treatment?: "oss_fernverkauf" | "regulaer"; variant?: "abschlag" } = {},
  ) {
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Lucía García",
      strasse: "Calle Mayor 1",
      plz: "28013",
      ort: "Madrid",
      land: "ES",
      email: "lucia@kunde.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const treatment = options.treatment ?? "oss_fernverkauf";
    return invoices.createDraft(actor, {
      contactId: contact.id,
      issueDate: "2026-09-20",
      serviceFrom: "2026-09-18",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: treatment,
      priceMode: "brutto",
      ...(treatment === "oss_fernverkauf"
        ? {
            taxDetails: {
              exemption: null,
              ancillary: null,
              foreignPlace: { country: options.country ?? "ES", postalCode: options.postalCode, noForeignVat: false },
              assetDisposal: false,
            },
          }
        : {}),
      ...(options.variant ? { variant: options.variant } : {}),
      lines: [{ description: "Lampe", quantity: 1000, unit: "Stk." as const, unitPrice: 12100, taxRate: (options.rate ?? 2100) as 1900 }],
    });
  }

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["soll", "ist"] as const) {
      const k = KONTEN[kontenrahmen];

      it(`${kontenrahmen}, ${versteuerung}: Forderung an Erlöse und OSS-Steuer, in der Voranmeldung nur Kz 45`, async () => {
        await reset(kontenrahmen, versteuerung);
        const invoice = await invoices.finalizeInvoice(actor, (await draft()).id, kleinunternehmerStand);
        expect(invoice).toMatchObject({ net: 10_000, tax: 2_100, gross: 12_100, taxTreatment: "oss_fernverkauf" });
        expect(await sql`select rate, base, tax from invoice_taxes`).toMatchObject([{ rate: 2100, base: 10_000, tax: 2_100 }]);

        const lines = await sql`select l.account, l.debit, l.credit, l.tax_code from journal_lines l join journal_entries e on e.id = l.entry_id
          where e.source_id = ${invoice.id} order by l.account`;
        expect(lines.map((l) => [l.account, Number(l.debit), Number(l.credit), l.tax_code])).toEqual(
          [
            [k.forderungen, 12_100, 0, null],
            [k.erloese, 0, 10_000, "OSS"],
            [k.steuer, 0, 2_100, "OSS"],
          ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        );

        const sep = await figures.computeVatFigures({ year: 2026, month: 9 });
        expect(sep).toMatchObject({ kz45: 10_000, kz81: 0, tax81: 0, kz86: 0, tax86: 0, kz21: 0, kz41: 0, kz66: 0 });
        const abgleichSep = await abgleich.vatAbgleich({ year: 2026, month: 9 });
        for (const zeile of abgleichSep.zeilen) expect(Math.abs(zeile.journal - zeile.quelle), zeile.posten).toBe(0);
      }, 60_000);
    }
  }

  it("Zahlung bei Ist: EÜR ohne die Steuer des Bestimmungslandes, Kz 45 nach Lieferung, kein DATEV-Stapel", async () => {
    await reset("SKR03", "ist");
    const invoice = await invoices.finalizeInvoice(actor, (await draft()).id, kleinunternehmerStand);
    const row = ["01.10.26", "01.10.26", "Gebucht", "Lucía García", "Testfirma", "Rechnung", "Eingang", "ES9121000418450200051332", "121,00", "", "", ""];
    await bank.importStatement(actor, { bytes: dkbCsv([row]), filename: "a.csv" }, null);
    const [tx] = await sql`select id from bank_transactions`;
    await bank.allocate(actor, { kind: "invoice", transactionId: tx!.id, invoiceId: invoice.id, amount: 12_100 });
    // Die Steuer des Bestimmungslandes ist ein durchlaufender Posten: weder Einnahme noch Ausgabe der EÜR
    const euer = await reports.euerForYear(2026);
    const betrag = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
    expect(betrag("einnahmenSteuerfrei")).toBe(10_000);
    expect(betrag("vereinnahmteUst")).toBe(0);
    expect(euer.gewinn).toBe(10_000);
    // Auch bei Ist zählt Kz 45 mit der Lieferung, nicht mit der Zahlung im Oktober
    expect(await figures.computeVatFigures({ year: 2026, month: 9 })).toMatchObject({ kz45: 10_000 });
    expect(await figures.computeVatFigures({ year: 2026, month: 10 })).toMatchObject({ kz45: 0, kz81: 0 });
    // Ohne EU-Land und Steuersatz je Buchung wäre ein DATEV-Stapel falsch
    await expect(datev.datevExport(2026, new Date("2026-11-05T10:00:00Z"))).rejects.toThrow(/OSS-Umsätze/);
  }, 60_000);

  it("Storno nimmt Kz 45 zurück", async () => {
    await reset("SKR03", "soll");
    const invoice = await invoices.finalizeInvoice(actor, (await draft()).id, kleinunternehmerStand);
    await invoices.cancelInvoice(actor, invoice.id, "2026-09-25");
    const sep = await figures.computeVatFigures({ year: 2026, month: 9 });
    expect(sep).toMatchObject({ kz45: 0, kz81: 0, tax81: 0 });
  }, 60_000);

  it("lehnt Satz und Land ab, die nicht zusammenpassen, und Kleinunternehmer", async () => {
    await reset("SKR03", "soll");
    // 19 % gibt es in Spanien nicht; 21 % in Frankreich ebenso wenig
    expect(await invoices.finalizeIssues((await draft({ rate: 1900 })).id)).toEqual(
      expect.arrayContaining([expect.stringContaining("19 % ist in ES kein Umsatzsteuersatz")]),
    );
    expect(await invoices.finalizeIssues((await draft({ country: "FR" })).id)).toEqual(expect.arrayContaining([expect.stringContaining("21 % ist in FR")]));
    // Kanarische Inseln: außerhalb des EU-Mehrwertsteuergebiets
    expect(await invoices.finalizeIssues((await draft({ postalCode: "38001" })).id)).toEqual(
      expect.arrayContaining([expect.stringContaining("Kanarische Inseln")]),
    );
    expect(await invoices.finalizeIssues((await draft({ variant: "abschlag" })).id)).toEqual(
      expect.arrayContaining([expect.stringContaining("Abschlags- und Schlussrechnungen mit OSS")]),
    );
    expect(await invoices.finalizeIssues((await draft()).id)).toEqual([]);
    await reset("SKR03", "soll", true);
    expect(await invoices.finalizeIssues((await draft()).id)).toEqual(expect.arrayContaining([expect.stringContaining("keine Union-Regelung")]));
  }, 60_000);

  it("lässt 21 % bei regulärer Besteuerung schon im Entwurf nicht zu", () => {
    const input = (taxTreatment: "regulaer" | "oss_fernverkauf") => ({
      contactId: null,
      issueDate: "2026-09-20",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment,
      lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 12100, taxRate: 2100 }],
    });
    expect(invoices.draftSchema.safeParse(input("regulaer")).error?.issues[0]?.message).toBe("Position 1: Steuersatz 21 % gibt es nur bei OSS");
    expect(invoices.draftSchema.safeParse(input("oss_fernverkauf")).success).toBe(true);
  });
});
