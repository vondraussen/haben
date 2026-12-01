import type { TaxTreatment } from "@haben/core";

const KU_HINT = "Die Kleinunternehmerregelung lässt eine eigene Befreiung oder einen geklärten ausländischen Leistungsort zu.";

/** Hinweis mit Vorschrift und Kennzahl unter der Auswahl der Behandlung; auch die Übernahme einer Fremdrechnung zeigt ihn */
export function treatmentHint(treatment: TaxTreatment, kleinunternehmer: boolean): string | undefined {
  switch (treatment) {
    case "kleinunternehmer":
      return kleinunternehmer
        ? "Kleinunternehmerregelung nach § 19 UStG, in den Einstellungen eingetragen. Eigene Befreiungen und geklärte Auslandsleistungen wählst du je Beleg."
        : "Kleinunternehmerregelung nach § 19 UStG; gilt nur, wenn sie in den Einstellungen eingeschaltet ist.";
    case "reverse_charge":
      return "Nur für Dienstleistungen und Nutzungsrechte (sonstige Leistungen, § 3 Abs. 9 UStG) an Unternehmen im EU-Ausland mit USt\u2011IdNr.; der Leistungsort liegt beim Kunden (§ 3a Abs. 2 UStG). Zusätzlich in der Zusammenfassenden Meldung angeben. Nicht für Privatkunden.";
    case "bauleistung_13b":
      return "Bauleistung (§ 13b Abs. 2 Nr. 4 UStG) an einen Unternehmer, der selbst nachhaltig Bauleistungen erbringt; Nachweis ist die Bescheinigung USt 1 TG seines Finanzamts (§ 13b Abs. 5 Satz 2 UStG). Der Kunde schuldet die Steuer, die Rechnung zeigt keine Umsatzsteuer und den Hinweis „Steuerschuldnerschaft des Leistungsempfängers“ (§ 14a Abs. 5 UStG). Haben meldet Kz 60. Nicht als Kleinunternehmer.";
    case "drittland":
      return "Dienstleistung oder Nutzungsrecht (sonstige Leistung, § 3 Abs. 9 UStG) mit Leistungsort im Nicht-EU-Ausland (§ 3a UStG): in Deutschland nicht steuerbar, Kz 45.";
    case "nicht_steuerbar":
      return "Kein Leistungsaustausch, etwa echter Schadensersatz oder nachgewiesene Mahnkosten. Belege nach Abschn. 1.3 Abs. 1 und 6 UStAE.";
    case "eu_sonstige":
      return "Ohne Reverse Charge: für geklärte Dienstleistungen und Nutzungsrechte mit Leistungsort im EU-Ausland (§ 3a UStG), auch an Privatkunden, ohne auszuweisende ausländische Umsatzsteuer. In Deutschland nicht steuerbar. Kein B2B-Reverse-Charge.";
    case "ig_lieferung":
      return "Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b, § 6a UStG): nur für Ware an einen Kunden mit USt\u2011IdNr. in einem anderen EU-Land. Den Gelangensnachweis (§ 17a UStDV) zur Rechnung aufbewahren; Haben meldet Kz 41 und die Zusammenfassende Meldung.";
    case "oss_fernverkauf":
      return "Ware an Privatkunden in einem anderen EU-Land (Fernverkauf, § 3c UStG) mit Umsatzsteuer und Satz des Lieferlands. Nur nach Anmeldung zum OSS beim BZSt, meist ab 10.000 € netto EU-Fernverkäufen im Jahr; darunter gilt der deutsche Satz. Haben meldet Kz 45; die Steuer führst du über die OSS-Steuererklärung ab.";
    case "ausfuhr":
      return "Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a, § 6 UStG): nur für Ware, die ins Drittland gelangt, mit Ausfuhrnachweis (§§ 8–11 UStDV). Dienstleistungen ins Drittland sind „Nicht-EU-Ausland: Dienstleistung oder Nutzungsrecht“.";
    case "steuerfrei":
      return `Steuerbefreiung nach § 4 UStG; die Vorschrift gibst du darunter an.${kleinunternehmer ? ` ${KU_HINT}` : ""}`;
    default:
      return kleinunternehmer ? KU_HINT : undefined;
  }
}
