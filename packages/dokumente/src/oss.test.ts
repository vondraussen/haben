import { describe, expect, it } from "vitest";
import { pdfData } from "./pdf.ts";
import { sampleBuyer, sampleDocument } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";
import { validateForFormat } from "./validate.ts";
import { buildEInvoice } from "./xml.ts";

const spanien = { ...sampleBuyer, land: "ES", plz: "28001", ort: "Madrid", ustId: undefined };
/** Endpreis 121,00 € brutto an eine Privatperson in Spanien: 100,00 € netto, 21,00 € Steuer */
const lines = [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 12100, taxRate: 2100 }] as const;
const oss = (patch: Partial<InvoiceDocument> = {}): InvoiceDocument => ({
  ...sampleDocument({ buyer: spanien, lines: [...lines], taxTreatment: "oss_fernverkauf", priceMode: "brutto" }),
  foreignPlace: { country: "ES", noForeignVat: false },
  ...patch,
});

describe("OSS-Rechnung", () => {
  it("weist die Steuer des Bestimmungslandes aus, mit Brutto-Endpreis", () => {
    const data = pdfData(oss());
    expect(data.totals.included?.rows.map((row) => row.value.replace(/\s/g, " "))).toEqual(["100,00 €", "21,00 €"]);
    expect(data.lines[0]?.rate).toBe("21 %");
    expect(data.taxNote).toBeNull();
  });

  it.each(["xrechnung-ubl", "xrechnung-cii"] as const)("schreibt Kategorie S mit 21 % ohne Befreiungsgrund in %s", async (format) => {
    const { xml } = await buildEInvoice(oss({ format }));
    expect(xml).toMatch(/>S</);
    expect(xml).toMatch(/>21(\.00)?</);
    expect(xml).not.toContain("VATEX");
    expect(xml).not.toContain("TaxExemptionReason");
    // Kategorie S braucht die USt-IdNr. des Verkäufers (BR-S-02), anders als O
    expect(xml).toContain("DE123456789");
  });

  it("verlangt Land und Satz des Lieferlands", () => {
    const { foreignPlace, ...ohneLand } = oss();
    expect(validateForFormat(oss())).toEqual([]);
    expect(validateForFormat(ohneLand)).toEqual(["Für OSS fehlen das Land, in dem die Beförderung endet, und der Leistungstag"]);
    expect(validateForFormat(oss({ foreignPlace: { country: "FR", noForeignVat: false } }))[0]).toContain("21 % ist in FR kein Umsatzsteuersatz");
    expect(validateForFormat(oss({ foreignPlace: { country: "ES", postalCode: "38001", noForeignVat: false } }))[0]).toContain("Kanarische Inseln");
  });

  it("lässt 21 % ohne OSS nicht durch", () => {
    const regulaer = sampleDocument({ lines: [...lines] });
    expect(validateForFormat(regulaer)).toContain("Nur Steuersätze 19 %, 7 % und 0 % werden unterstützt");
  });
});
