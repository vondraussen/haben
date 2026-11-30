import type { SevAccountingContact } from "./types.ts";

/*
 * DATEV-Personenkonten aus sevDesk (GET /AccountingContact): Debitor- und Kreditornummer je Kontakt, damit ein
 * DATEV-Export aus Haben dieselben Personenkonten nennt wie der alte Stand (#472). Die Bereiche prüft Haben am Kontakt
 * (10000–69999 Debitor, 70000–99999 Kreditor bei vierstelligen Sachkonten, in SKR03 und SKR04 gleich).
 */

export interface SevPersonenkonto {
  /** Kontakt in sevDesk */
  sevdeskId: string;
  debitor: number | null;
  kreditor: number | null;
}

/** Nummer aus Text oder Zahl; nur ganze positive Zahlen, sonst keine */
function nummer(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  return /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Nummern je Kontakt. Einträge ohne Kontakt (gelöschte Kontakte) zählen nur als `ohneKontakt`; ein Kontakt mit mehreren
 * Einträgen behält je Rolle die erste Nummer.
 */
export function mapSevPersonenkonten(entries: Iterable<SevAccountingContact>): { konten: SevPersonenkonto[]; ohneKontakt: number } {
  const byContact = new Map<string, SevPersonenkonto>();
  let ohneKontakt = 0;
  for (const e of entries) {
    const sevdeskId = e.contact?.id == null || e.contact.id === "" ? null : String(e.contact.id);
    const debitor = nummer(e.debitorNumber);
    const kreditor = nummer(e.creditorNumber);
    if (debitor === null && kreditor === null) continue;
    if (!sevdeskId) {
      ohneKontakt += 1;
      continue;
    }
    const known = byContact.get(sevdeskId);
    if (known) {
      known.debitor ??= debitor;
      known.kreditor ??= kreditor;
    } else byContact.set(sevdeskId, { sevdeskId, debitor, kreditor });
  }
  return { konten: [...byContact.values()], ohneKontakt };
}
