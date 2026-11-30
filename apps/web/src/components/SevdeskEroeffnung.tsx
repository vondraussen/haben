import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { getManualEntryForm } from "../server/functions/journal.ts";
import { formatDate } from "../lib/format.ts";

type Data = NonNullable<Awaited<ReturnType<typeof getManualEntryForm>>["sevdeskEroeffnung"]>;

/**
 * Vorschlag für die Bankbestände in der Eröffnungsbuchung aus dem Umzug aus sevDesk (#472), nur GmbH und UG: je Konto der
 * Anfangsbestand, den eine Person im Umzug bestätigt oder festgelegt hat. „In die Buchung übernehmen“ füllt das Formular;
 * gebucht wird erst mit „Buchen“.
 */
export function SevdeskEroeffnung({ data, onUebernehmen }: { data: Data; onUebernehmen: () => void }) {
  const headingId = useId();
  return (
    <section className="card stack" aria-labelledby={headingId}>
      <h2 id={headingId} style={{ margin: 0 }}>
        Bankbestände aus sevDesk
      </h2>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Anfangsbestände zum {formatDate(data.datum)}, im{" "}
        <Link to="/archiv" search={{ ansicht: "umzug" }}>
          Umzug
        </Link>{" "}
        bestätigt oder festgelegt, gegen 9000 Saldenvorträge. Übernimm sie ins Formular und ergänze die übrigen Bestandskonten.
      </p>
      {data.zeilen.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
          {data.zeilen.map((z) => (
            <li key={z.konto}>
              <span className="mono">{z.konto}</span> {z.bezeichnung}: <span className="amount">{formatEuro(z.betrag)}</span>
            </li>
          ))}
        </ul>
      )}
      {data.offen.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          Noch nicht bestätigt: {data.offen.join(", ")}. Bestätige den Stand im Umzug, dann steht er hier.
        </p>
      )}
      {data.zeilen.length > 0 && (
        <div className="actions">
          <button type="button" className="btn" onClick={onUebernehmen}>
            In die Buchung übernehmen
          </button>
        </div>
      )}
    </section>
  );
}
