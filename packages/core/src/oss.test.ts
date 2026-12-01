import { describe, expect, it } from "vitest";
import { computeInvoiceTotals } from "./invoice.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { OSS_SAETZE, ossIssues, ossLandCode, ossLineRate, ossSaetze } from "./oss-saetze.ts";
import { ACCOUNTS, invoicePaymentPosting, invoicePosting, invoiceWriteOffPosting, revenueTaxCode, type Kontenrahmen } from "./posting.ts";
import { EU_COUNTRIES, treatmentIssues } from "./treatment.ts";
import { outgoingTaxIssues } from "./outgoing-tax-policy.ts";

const KONTENRAHMEN: Kontenrahmen[] = ["SKR03", "SKR04"];

/** Spanien: 121,00 € brutto bei 21 % sind 100,00 € netto und 21,00 € Steuer (Beispiel der OSS-Importhilfe: 100,00 und 21,00) */
const spanien = () => computeInvoiceTotals([{ quantity: 1000, unitPrice: 12100, taxRate: 2100 }], "brutto");

describe("Sätze der Mitgliedstaaten", () => {
  it("kennt jeden EU-Staat außer Deutschland, mit dem Normalsatz zuerst", () => {
    expect(Object.keys(OSS_SAETZE).sort()).toEqual([...EU_COUNTRIES].filter((c) => c !== "DE").sort());
    expect(ossSaetze("ES")[0]).toBe(2100);
    expect(ossSaetze("fi")[0]).toBe(2550);
    expect(ossSaetze("DE")).toEqual([]);
  });

  it("setzt beim Wechsel des Landes den Satz der Position: bleibt, wenn das Land ihn hat, sonst Normalsatz", () => {
    expect(ossLineRate("ES", 1900)).toBe(2100);
    expect(ossLineRate("FR", 1000)).toBe(1000);
    expect(ossLineRate("ES", 2100)).toBe(2100);
    expect(ossLineRate(undefined, 1900)).toBe(1900);
  });

  it("schreibt Griechenland für das BZSt EL", () => {
    expect(ossLandCode("GR")).toBe("EL");
    expect(ossLandCode("ES")).toBe("ES");
  });
});

describe("ossIssues", () => {
  const ok = { country: "ES", date: "2026-03-01", rates: [2100, 1000] };

  it("lässt Normalsatz und ermäßigten Satz des Landes zu", () => {
    expect(ossIssues(ok)).toEqual([]);
  });

  it("weist einen Satz ab, den das Land nicht hat, auch den deutschen", () => {
    expect(ossIssues({ ...ok, rates: [1900] })).toEqual(["19 % ist in ES kein Umsatzsteuersatz; möglich: 21 %, 10 %, 4 %"]);
    expect(ossIssues({ ...ok, rates: [1900, 1900] })).toHaveLength(1);
  });

  it("weist 0 % ab: Nullwerte nimmt die Importfunktion des BZSt nicht", () => {
    expect(ossIssues({ ...ok, rates: [0] })).toHaveLength(1);
  });

  it("verlangt das Land und lehnt Deutschland und Drittländer ab", () => {
    expect(ossIssues({ ...ok, country: "" })).toEqual(["Für OSS fehlt das Land, in dem die Beförderung endet"]);
    expect(ossIssues({ ...ok, country: "DE" })[0]).toContain("anderen EU-Mitgliedstaat als Deutschland");
    expect(ossIssues({ ...ok, country: "CH", rates: [810] })[0]).toContain("anderen EU-Mitgliedstaat");
  });

  it("lehnt Sondergebiete außerhalb des EU-Mehrwertsteuergebiets ab", () => {
    expect(ossIssues({ ...ok, postalCode: "38001" })[0]).toContain("Kanarische Inseln");
    expect(ossIssues({ ...ok, postalCode: "28001" })).toEqual([]);
  });

  it("hat vor dem Stand der Tabelle keine Sätze", () => {
    expect(ossIssues({ ...ok, date: "2025-12-31" })[0]).toContain("2026-01-01");
  });
});

describe("treatmentIssues für OSS", () => {
  it("verlangt Land und Leistungstag und prüft statt 0 % die Sätze des Landes", () => {
    expect(treatmentIssues("oss_fernverkauf", { rates: [2100] })).toHaveLength(1);
    expect(treatmentIssues("oss_fernverkauf", { rates: [2100], foreignPlace: { country: "ES", noForeignVat: false }, serviceDate: "2026-03-01" })).toEqual([]);
    expect(treatmentIssues("oss_fernverkauf", { rates: [1900], foreignPlace: { country: "ES", noForeignVat: false }, serviceDate: "2026-03-01" })).toHaveLength(
      1,
    );
  });

  it("sperrt Kleinunternehmer", () => {
    expect(outgoingTaxIssues("oss_fernverkauf", null, true)[0]).toContain("Union-Regelung");
    expect(outgoingTaxIssues("oss_fernverkauf", null, false)).toEqual([]);
  });
});

describe("Buchung einer OSS-Rechnung", () => {
  it("rechnet Spanien auf den Cent", () => {
    expect(spanien()).toMatchObject({ net: 10000, tax: 2100, gross: 12100, taxes: [{ rate: 2100, base: 10000, tax: 2100 }] });
  });

  it.each(KONTENRAHMEN)("%s: Forderung an Erlöse und OSS-Steuer, die Zeilen gehen auf", (kr) => {
    const a = ACCOUNTS[kr];
    for (const versteuerung of ["soll", "ist"] as const) {
      const lines = invoicePosting(spanien(), kr, versteuerung, "oss_fernverkauf");
      expect(lines.map(({ account, debit, credit, taxCode }) => ({ account, debit, credit, taxCode }))).toEqual([
        { account: a.forderungen, debit: 12100, credit: 0, taxCode: null },
        { account: a.erloeseSonder.oss_fernverkauf, debit: 0, credit: 10000, taxCode: "OSS" },
        { account: a.ustOss, debit: 0, credit: 2100, taxCode: "OSS" },
      ]);
      expect(lines.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
    }
  });

  it.each(KONTENRAHMEN)("%s: nur Kz 45, keine Steuer in der Voranmeldung, auch bei Ist", (kr) => {
    for (const versteuerung of ["soll", "ist"] as const) {
      const k = kennzahlenAusJournal(kr, versteuerung, [invoicePosting(spanien(), kr, versteuerung, "oss_fernverkauf")]);
      expect(Object.fromEntries(Object.entries(k).filter(([, v]) => v !== 0))).toEqual({ kz45: 10000 });
    }
  });

  it.each(KONTENRAHMEN)("%s: Zahlung bei Ist bucht nichts um, die Steuer liegt schon auf dem OSS-Konto", (kr) => {
    const lines = invoicePaymentPosting(spanien(), 12100, kr, "ist", undefined, "oss_fernverkauf");
    expect(lines.map((l) => l.account)).toEqual([ACCOUNTS[kr].bank, ACCOUNTS[kr].forderungen]);
  });

  it.each(KONTENRAHMEN)("%s: Forderungsausfall mindert Kz 45, nicht Kz 50", (kr) => {
    const lines = invoiceWriteOffPosting("forderungsausfall", spanien(), 12100, kr, "soll", "oss_fernverkauf");
    const k = kennzahlenAusJournal(kr, "soll", [invoicePosting(spanien(), kr, "soll", "oss_fernverkauf"), lines]);
    expect(Object.fromEntries(Object.entries(k).filter(([, v]) => v !== 0))).toEqual({});
    expect(lines.find((l) => l.account === ACCOUNTS[kr].ustOss)).toMatchObject({ debit: 2100 });
  });

  it("gibt für jeden Satz den Schlüssel OSS", () => {
    expect([2100, 1000, 400].map((rate) => revenueTaxCode(rate, "oss_fernverkauf"))).toEqual(["OSS", "OSS", "OSS"]);
  });
});
