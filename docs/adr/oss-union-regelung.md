---
title: "Plan: OSS (Union-Regelung) für Fernverkäufe an Privatpersonen im EU-Ausland"
description: >-
  Plan, wie Haben Rechnungen mit dem Steuersatz des Bestimmungslandes (§ 3c UStG, One-Stop-Shop nach § 18j UStG)
  erstellen, buchen und über das BZSt melden kann. Stand der Prüfung, Entwurf, Schritte, offene Fragen.
---

# Plan: OSS (Union-Regelung) für Fernverkäufe an Privatpersonen im EU-Ausland

**Status:** Entwurf; Schritt 1 und 2 sind umgesetzt, die übrigen nicht, abgestimmt ist noch nichts. Ein Issue gibt es nicht ([Suche](https://github.com/Speicherstadt/haben/issues?q=OSS%20OR%20Fernverkauf%20OR%20One-Stop)).
**Bezug:** [Rechnungen](../rechnungen.md#umsatzsteuer-auf-der-rechnung), [Umsatzsteuer](../umsatzsteuer.md), [Datenmodell](../architektur-datenmodell.md).
**Umfang:** Warenlieferungen vom Inland aus an Privatpersonen in einem anderen EU-Mitgliedstaat, Steuer des Bestimmungslandes, Meldung als OSS-Steuererklärung (BZSt, EU-Regelung). Nicht im Umfang: Kleinunternehmer (§ 19a), IOSS, Nicht-EU-Regelung, Marktplatz-Lieferfiktion (§ 3 Abs. 3a), Lager im Ausland.

## Stand in Haben

Geprüft auf `main` (39b3409), nicht aus dem Gedächtnis:

- **Ausdrücklich nicht unterstützt:** [`rechnungen.md`](../rechnungen.md) („Ausländische Steuersätze, OSS und das besondere EU-Kleinunternehmerverfahren nach § 19a werden hier nicht abgewickelt“, „Versandhandel an Privatkunden im EU-Ausland (One-Stop-Shop)“) und der Hinweis in `OutgoingTaxFields.tsx`.
- **Steuersätze:** Alles außer „Regulär“ steht auf 0 % (`revenueTaxCode` wirft sonst), „Regulär“ kennt nur 19 %, 7 % und 0 % (`vatRate`, `ACCOUNTS.*.ust` mit den Schlüsseln `1900`/`700`, `posting.ts`, `kontenplan.ts`).
- **Behandlungen:** `TAX_TREATMENTS` in `packages/core/src/treatment.ts`; `eu_sonstige` ist die Dienstleistung ohne ausländische Steuer, `ig_lieferung` nur B2B mit USt-IdNr. Eine EU-Lieferung an Privatpersonen mit ausländischer Steuer gibt es nicht.
- **Leistungsort:** `OutgoingTaxDetails.foreignPlace` hält den Ort einer Dienstleistung samt Bestätigung „keine ausländische Steuer“; für ein Verbrauchsland mit Steuer passt es nicht.
- **Steuer je Rechnung:** `invoice_taxes` hat den Schlüssel (Rechnung, Satz), kein Land. Das genügt, solange eine Rechnung genau ein Verbrauchsland hat.
- **Kennzahlen:** `NichtSteuerbar` landet in Kz 45 (`journal-kennzahlen.ts`); Soll/Ist-Zuordnung über `NACH_RECHNUNGSDATUM` in `vat-figures.ts`.
- **Bruttopreise:** nur bei „Regulär“; für B2C wäre das der Normalfall.
- **Länder:** `EU_COUNTRIES` schreibt Griechenland `GR`, die ZM und das BZSt `EL` (`zm.ts` wandelt schon um). `vatTerritory` erkennt Sondergebiete (Kanaren, Helgoland, …), die nicht zum Mehrwertsteuergebiet der EU gehören.
- **Es gibt:** Gesamtumsatz-Auswertung (Schwellenwerte), Fristen, Fremdwährungskurse, ZM-Seite als Vorbild für eine Meldeseite, Datenmodell ohne CHECK auf `tax_treatment` (nur TypeScript-Enum, keine Migration für den neuen Wert nötig).

## Fachliche Quellen

| Aussage | Quelle |
| --- | --- |
| EU-weite Schwelle 10.000 € netto für Fernverkäufe und Telekommunikations-/Rundfunk-/elektronische Leistungen; darunter gilt deutsche Steuer; Teilnahme ist ein Wahlrecht, anzuzeigen vor Beginn des Besteuerungszeitraums | [DATEV: One-Stop-Shop-Verfahren](https://www.datev.de/web/de/berufsgruppenuebergreifend/gesetzliche-themen/one-stop-shop-verfahren), §§ 3c, 18j UStG |
| Meldung über das BZStOnline-Portal; offizielle Schnittstelle gibt es nicht, aber einen **CSV-Import** (Version 2.0, UTF-8, höchstens 6.000 Zeilen) | [ELSTER-Importhilfe OSS EU](https://www.elster.de/eportal/helpGlobal?themaGlobal=osseust_import) |
| DATEV bucht auf Automatikkonto SKR03 8320 / SKR04 4320 mit Steuerschlüssel 240 (früher 10), Steuer SKR04 3817, Ausweis in Kz 45 | [pathway: OSS-Konteneinrichtung](https://hilfe.pathway-solutions.de/de/knowledge/datev/oss-konteneinrichtung) (Sekundärquelle, gegen den DATEV-Kontenrahmen 2026 prüfen) |

**CSV-Zeilen, die Haben erzeugen müsste** (Importhilfe, Beispiel 1 und 2):

```text
#v2.0
1,NL                              Land des Verbrauchs, je Land einmal
3,NL,STANDARD,21.00,100.00,21.00  Warenlieferung vom Inland: Land, Typ, Satz, Netto, Steuer
6,IT,2021,3,500.00,580.00         Berichtigung früherer Quartale
```

Griechenland heißt dort `EL`, Nordirland `XI` (nur Waren). Der Steuerbetrag darf höchstens 5 € vom Rechenwert abweichen; Nullwerte sind seit Version 2.0 nicht zulässig.

## Entwurf

1. **Neue Behandlung `oss_fernverkauf`** („EU-Privatkunde: Ware mit Steuer des Bestimmungslandes (OSS)“) in `TAX_TREATMENTS`. Steuerkategorie der E-Rechnung `S` mit dem Satz des Landes; die B2C-Rechnung braucht keine E-Rechnung, das PDF genügt, die Kategorie wird trotzdem im KoSIT-Test geprüft.
2. **Lieferland an der Rechnung:** das Land, in dem die Beförderung endet, im vorhandenen Feld `taxDetails.foreignPlace` (mit `noForeignVat: false`), vorbelegt mit dem Land der Kundenanschrift, solange es ein anderer EU-Staat ist; eine eigene Lieferanschrift gibt es in Haben nicht. `vatTerritory` lehnt Sondergebiete und Deutschland ab; Länder nur aus den OSS-Ländern der Importhilfe (ohne DE).
3. **Satztabelle** `packages/core/src/oss-saetze.ts`: je Land Normalsatz und weitere Sätze in Basispunkten, ein Stand ab 2026-01-01 (bei einer Satzänderung Stufen mit Datum ergänzen). Pflege über den Skill `jahreswerte`; Test: jedes EU-Land außer DE hat einen Eintrag. Eine Position wählt einen Satz aus der Liste des Landes; Normalsatz ist die Vorgabe, ermäßigte Sätze wählt der Nutzer je Position (Artikel können später einen Vorgabetyp tragen).
4. **Buchung:** `revenueTaxCode` und `revenueAccount` kennen die Behandlung; Forderung an Erlöse (SKR03 8320, SKR04 4320) und ein eigenes Konto „Umsatzsteuer im anderen EU-Land“ (SKR03 1767, SKR04 3817). Neuer Steuerschlüssel `OSS` im Journal; der DATEV-Export (BU 240) folgt in Schritt 4. Die Steuer geht nicht auf 1776/1771 und in keine Kennzahl, die Bemessungsgrundlage in Kz 45.
5. **Preise:** Bruttopreise zulassen (`priceMode`), Netto und Steuer aus dem Satz des Landes.
6. **Einstellung** „Teilnahme am OSS seit …“ in den Firmendaten (Migration, Datum, leer = aus): schaltet die Behandlung frei wie die Kleinunternehmerregelung ihre; für Kleinunternehmer gesperrt (`outgoingTaxIssues`, schon umgesetzt). Ein Kunde mit USt-IdNr. bekommt den Hinweis auf `ig_lieferung`. Die Einstellung kommt mit Schritt 3; bis dahin ist die Behandlung für jeden Nicht-Kleinunternehmer wählbar, der Hinweis darunter nennt die Voraussetzungen.
7. **Schwellenwert:** Hinweis im Rechnungseditor und auf der Übersicht, sobald die EU-Fernverkäufe an Privatpersonen im laufenden oder im Vorjahr 10.000 € netto erreichen; bis dahin bleibt „Regulär“ (deutsche Steuer) richtig. Bausteine aus der Gesamtumsatz-Auswertung.
8. **Meldeseite** `Umsatzsteuer › OSS` (`/umsatzsteuer/oss/<Jahr>-Q<Quartal>`), Vorbild ZM-Seite: je Land und Satz Bemessungsgrundlage und Steuer, Liste der Rechnungen dahinter, Download der CSV (Satzart 1, 3, später 6). Die Übermittlung bleibt von Hand im BZStOnline-Portal; Frist (Quartalsende plus ein Monat) in den Fristen. Die Zuordnung zum Quartal folgt dem Leistungstag (`serviceDate`).
9. **Fremdwährung:** zunächst nur EUR-Rechnungen mit OSS; Umrechnung nach EZB-Kurs des letzten Quartalstags ist eine eigene Stufe.
10. **Weitere Stellen**, die der Compiler bei einem neuen `TaxTreatment` anzeigt (aus der Suche nach `TaxTreatment` und `ig_lieferung`): Angebote, Serienrechnungen, Entwurfsschema, API und MCP (`api.md`, `mcp/tools.ts`), Fremdsystem-Import (`external-schema.ts`, `legacy-import-tax.ts`, sevDesk-/FastBill-Vorlagen), Anzahlungen und Schlussrechnung (`advance-*`), PDF (`packages/dokumente`: Hinweistext, Summenblock je Satz), E-Bilanz-Zuordnung (`ebilanz.ts`), Gesamtumsatz (`gesamtumsatz-journal.ts`), Abgleich (`abgleich-beleg.ts`).

## Schritte (ein Pull Request, ein Thema)

| # | Inhalt | Prüfung |
| --- | --- | --- |
| 0 | Issue und Abstimmung mit dem Maintainer (`vorhaben-klaeren`); Konten, Soll/Ist und Kz 45 mit der Steuerberatung | Antworten auf die offenen Fragen unten |
| 1 | **Umgesetzt.** Kern in `packages/core`: Satztabelle, Behandlung `oss_fernverkauf`, Steuerschlüssel `OSS`, Konten, Buchung, Kz 45. Zunächst ohne Oberfläche; die Dokumentprüfung (`validate.ts`) wies OSS-Rechnungen ab, solange Land und Leistungstag fehlten | `oss.test.ts` ohne Datenbank: Buchung geht auf, 121,00 € brutto Spanien = 100,00 + 21,00, falscher Satz für das Land, Sondergebiet und Kleinunternehmer abgelehnt, nur Kz 45 bei Soll und Ist, Zahlung und Forderungsausfall |
| 2 | **Umgesetzt.** Rechnung und Angebot: Editor (Lieferland, Satz je Position aus der Liste des Landes, Brutto-Endpreise), Entwurfs- und API-Schema, Festschreiben (Prüfungen), PDF und E-Rechnung (Kategorie S mit dem Satz des Landes), Voranmeldung (Kz 45, nach Rechnungsdatum), Abgleich, Doku. Das Lieferland steht in `taxDetails.foreignPlace`; ein eigenes Feld `oss` war nicht nötig | `oss-fernverkauf.test.ts` mit Postgres: Journal, Kz 45 bei Soll und Ist in SKR03 und SKR04, Abgleich ohne Abweichung, Storno, EÜR, abgewiesene Fälle; `oss.test.ts` der Dokumente: PDF, XML (Kategorie S, kein Befreiungsgrund), Validierung. Nicht gelaufen: Playwright, KoSIT-Validator |
| 3 | Einstellung „Teilnahme am OSS seit …“ (Migration; schaltet die Behandlung frei), OSS-Seite, CSV-Export, Frist, Schwellenwert-Hinweis | Golden-Test gegen die Beispiele der Importhilfe, Test mit Quartalsgrenze und Griechenland (`EL`) |
| 4 | Storno und Gutschrift über Quartale (Satzart 6), Fremdwährung, Abschlags- und Schlussrechnung, Serienrechnung, Fremdrechnung, DATEV-Export mit BU 240 und den EU-Spalten (bis dahin lehnt der Export Zeiträume mit OSS ab), Importe | je eigener Test |

Jeder Schritt bringt seine Doku in `rechnungen.md`/`umsatzsteuer.md` mit und streicht dort den Satz „nicht unterstützt“.

## Offene Fragen und Risiken

- **Konten:** SKR03 1767/8320 und SKR04 3817/4320 stehen im Kern; 1767/3817 nennt DATEV-Dok. 1020263, 8320/4320 die Kontenlisten von buchungssatz.de (Sekundärquelle). Ob Steuerschlüssel 240 (BU 240 im DATEV-Export) und die Konten im Kontenrahmen 2026 unverändert gelten, ist noch zu prüfen; Haben gleicht Konten vor dem Echtbetrieb mit der Steuerberatung ab.
- **Steuersätze:** Die Tabelle in `oss-saetze.ts` folgt der Tax Foundation (aus TEDB) und weicht bei Litauen und Zypern von zwei anderen Zusammenstellungen ab; die EU-Kommission selbst ließ sich beim Abruf nicht lesen. Vor dem Echtbetrieb gegen TEDB abgleichen.
- **Voranmeldung:** Kz 45 für OSS-Umsätze nennt DATEV-Dok. 1020263 („Auswertung UStVA Kz 45“); gegen die Anleitung zur UStVA 2026 bestätigen.
- **Soll/Ist:** ob § 20 UStG (Ist-Versteuerung) für OSS-Umsätze greift oder immer nach Lieferung gemeldet wird. Umgesetzt ist: Kz 45 nach Rechnungsdatum und die Steuer sofort auf dem OSS-Konto, wie bei Leistungen ins Drittland (`NACH_RECHNUNGSDATUM`); **ungeprüft**.
- **EÜR:** Die Steuer des Bestimmungslandes zählt in der EÜR weder als Einnahme noch als Ausgabe (durchlaufender Posten, § 4 Abs. 3 Satz 2 EStG); mit der Steuerberatung bestätigen.
- **Wahlrecht und Bindung:** Frist der Anzeige und Mindestdauer der Teilnahme (§ 18j UStG) für den Hilfetext der Einstellung.
- **Ermäßigte Sätze:** welche Ware in welchem Land ermäßigt ist, entscheidet der Nutzer; Haben prüft nur, ob der Satz im Land existiert.
- **Marktplätze:** Verkauf über Amazon/Etsy liegt bei der Lieferfiktion des Betreibers, nicht bei der Union-Regelung des Verkäufers; die Importe dürfen solche Umsätze nicht als OSS buchen.
- **Haftung:** BZSt schließt die Haftung für die CSV-Importfunktion aus; die Datei ist vor dem Absenden zu prüfen.
- **Lizenz:** das Fork bleibt AGPL-3.0; ein Beitrag zurück nach `Speicherstadt/haben` braucht zuerst die Zustimmung des Maintainers (Schritt 0).
