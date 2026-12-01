import type { BasisPoints } from "./money.ts";
import { vatTerritory } from "./vat-territories.ts";

/**
 * Umsatzsteuersätze der Mitgliedstaaten für Fernverkäufe an Privatpersonen (Union-Regelung, § 18j UStG), je Land
 * (ISO 3166-1) in Basispunkten, der Normalsatz zuerst, dann ermäßigte, stark ermäßigte und Parkplatzsätze. Deutschland fehlt:
 * Dort gilt die Regulär-Behandlung. Ohne Nordirland (Waren, Ländercode XI beim BZSt).
 *
 * Stand 1. Januar 2026. Maßgeblich ist die Taxes-in-Europe-Datenbank der EU-Kommission
 * (https://ec.europa.eu/taxation_customs/tedb/), die sich beim Abruf nicht lesen ließ; die Tabelle folgt der Zusammenstellung der
 * Tax Foundation daraus (https://taxfoundation.org/data/all/eu/value-added-tax-vat-rates-europe/), geprüft gegen
 * veriport.io/vat-rates und eutaxflow.com/vat-rates-2026; Finnland 13,5 % nach OECD, Tax Policy Reforms 2026. Die Quellen
 * weichen bei Litauen (9 und 12 %) und Zypern (3 %) ab; die Tabelle nimmt dort die Obermenge. Sie ist eine Plausibilitätsprüfung:
 * welcher Satz für welche Ware gilt, entscheidet der Nutzer. Der Satz 0 % fehlt mit Absicht, die Importfunktion des BZSt
 * lässt keine Nullwerte zu.
 *
 * shortcut: ein Stand für alle Zeiträume ab OSS_SAETZE_AB, bei einer Satzänderung Stufen mit Datum ergänzen und die alte
 * Tabelle für frühere Leistungstage behalten.
 */
export const OSS_SAETZE: Readonly<Record<string, readonly [BasisPoints, ...BasisPoints[]]>> = {
  AT: [2000, 1000, 1300],
  BE: [2100, 600, 1200],
  BG: [2000, 900],
  HR: [2500, 500, 1300],
  CY: [1900, 500, 900, 300],
  CZ: [2100, 1200],
  DK: [2500],
  EE: [2400, 900, 1300],
  FI: [2550, 1000, 1350],
  FR: [2000, 550, 1000, 210],
  GR: [2400, 600, 1300],
  HU: [2700, 500, 1800],
  IE: [2300, 900, 1350, 480],
  IT: [2200, 500, 1000, 400],
  LV: [2100, 500, 1200],
  LT: [2100, 500, 900, 1200],
  LU: [1700, 800, 300, 1400],
  MT: [1800, 500, 700, 1200],
  NL: [2100, 900],
  PL: [2300, 500, 800],
  PT: [2300, 600, 1300],
  RO: [2100, 1100],
  SK: [2300, 500, 1900],
  SI: [2200, 500, 950],
  ES: [2100, 1000, 400],
  SE: [2500, 600, 1200],
};

/** Erster Leistungstag, für den die Tabelle gilt */
export const OSS_SAETZE_AB = "2026-01-01";

/** Ländercode in der OSS-Steuererklärung des BZSt: wie ISO 3166-1, nur Griechenland heißt EL */
export function ossLandCode(country: string): string {
  return country === "GR" ? "EL" : country;
}

/** Sätze des Verbrauchslandes, der Normalsatz zuerst; leer, wenn dort kein OSS möglich ist */
export function ossSaetze(country: string | null | undefined): readonly BasisPoints[] {
  return OSS_SAETZE[country?.trim().toUpperCase() ?? ""] ?? [];
}

/** Satz einer Position nach einem Wechsel von Behandlung oder Land: bleibt, wenn das Land ihn hat, sonst dessen Normalsatz; ohne Land unverändert */
export function ossLineRate(country: string | null | undefined, current: BasisPoints): BasisPoints {
  const saetze = ossSaetze(country);
  return saetze.length === 0 || saetze.includes(current) ? current : saetze[0]!;
}

/**
 * Was gegen eine Lieferung mit OSS spricht: Verbrauchsland (Ende der Beförderung), Leistungstag und die Sätze der Positionen.
 * Leer = in Ordnung. Das Land ist der Ort, an dem die Beförderung endet, nicht die Rechnungsanschrift.
 * § 3c UStG: https://www.gesetze-im-internet.de/ustg_1980/__3c.html, § 18j UStG: https://www.gesetze-im-internet.de/ustg_1980/__18j.html
 */
export function ossIssues(input: { country?: string | null; postalCode?: string | null; date: string; rates: readonly BasisPoints[] }): string[] {
  const country = input.country?.trim().toUpperCase();
  if (!country) return ["Für OSS fehlt das Land, in dem die Beförderung endet"];
  // Sondergebiete (Kanaren, Helgoland, …) liegen außerhalb des Mehrwertsteuergebiets der EU: Ausfuhr, nicht OSS
  const territory = vatTerritory(country, input.postalCode);
  if (territory) return [`${territory} gehört nicht zum Mehrwertsteuergebiet der EU; für Lieferungen dorthin gilt die Ausfuhr, nicht OSS`];
  const saetze = OSS_SAETZE[country];
  if (!saetze) return [`${country}: OSS gilt nur für Lieferungen in einen anderen EU-Mitgliedstaat als Deutschland`];
  if (input.date < OSS_SAETZE_AB) return [`Für Lieferungen vor dem ${OSS_SAETZE_AB} hat Haben keine Steuersätze der Mitgliedstaaten`];
  return [...new Set(input.rates.filter((rate) => !saetze.includes(rate)))].map(
    (rate) => `${rate / 100} % ist in ${country} kein Umsatzsteuersatz; möglich: ${saetze.map((s) => `${s / 100} %`).join(", ")}`,
  );
}
