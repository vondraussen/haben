import { describe, expect, it } from "vitest";
import { sevdeskEroeffnungZeilen } from "./-buchungs-zeile.tsx";

describe("sevdeskEroeffnungZeilen", () => {
  it("stellt Guthaben ins Soll, ein Minus ins Haben und den Saldo gegen 9000, Schlüssel ab dem ersten freien", () => {
    const zeilen = sevdeskEroeffnungZeilen(
      [
        { konto: "1200", betrag: 123456 },
        { konto: "1801", betrag: -5790 },
      ],
      7,
    );
    expect(zeilen.map((z) => [z.key, z.account, z.debit, z.credit])).toEqual([
      [7, "1200", "1.234,56", ""],
      [8, "1801", "", "57,90"],
      [9, "9000", "", "1.176,66"],
    ]);
  });

  it("bucht bei einem Minus in Summe 9000 im Soll", () => {
    const zeilen = sevdeskEroeffnungZeilen([{ konto: "1800", betrag: -2500 }], 3);
    expect(zeilen.map((z) => [z.account, z.debit, z.credit])).toEqual([
      ["1800", "", "25,00"],
      ["9000", "25,00", ""],
    ]);
  });
});
