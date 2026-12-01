import { continuesQuoteBlock, discountedLineAmount, formatEuro, ITEM_NUMBER_MAX, LINE_DETAIL_MAX, lineSubtotals, TAX_RATES } from "@haben/core";
import type { ReactNode } from "react";
import {
  emptyLine,
  type LineState,
  lineRateOptions,
  type PositionsFeld,
  positionsFehler,
  positionsSchluessel,
  rateLabel,
  sameText,
} from "../lib/editor-lines.ts";
import { unitOptions } from "../lib/units.ts";
import {
  type Griff,
  type SortableList as SortableListModel,
  SortableBlock,
  SortableList,
  type SortableListBlock,
  useSortableList,
} from "../lib/use-sortable-list.tsx";
import { ArbeitskostenField, LineArbeitskosten } from "./ArbeitskostenField.tsx";
import { ArticleCombobox, CatalogCombobox } from "./ArticleCombobox.tsx";
import { Field } from "./Field.tsx";
import { FormattedTextarea } from "./FormattedTextarea.tsx";
import { Icon } from "./Icon.tsx";
import { LineAmount, LineCell } from "./LineCell.tsx";
import { aloneInBundle, LineHeading, LineHiddenPrice, lineLayoutActions, LineSubtotal } from "./LineLayout.tsx";
import { LineKind } from "./LineKind.tsx";
import { MoreActionsMenu } from "./MoreActionsMenu.tsx";
import { PositionGriff } from "./PositionGriff.tsx";
import { PositionsMeldungen, zellenAttribute } from "./PositionsFehler.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import { TextBlockField } from "./TextBlockField.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";
import { BELEG_PLATZHALTER } from "@haben/core";

// Karte „Positionen“: Einleitung, je Zeile eine Position, Gesamtrabatt und Hinweis

export function InvoiceEditorLines({ editor }: { editor: InvoiceEditorModel }) {
  const {
    amountLabel,
    arbeitskostenAusweisen,
    articles,
    contactId,
    discountIssue,
    discountText,
    editable,
    grossPrices,
    insertArticle,
    intro,
    kindIssue,
    lines,
    note,
    propertyRetention,
    quote,
    setDirty,
    setDiscountText,
    setIntro,
    setLines,
    setNote,
    setArbeitskostenAusweisen,
    setPropertyRetention,
    special,
    textBlocks,
    touch,
  } = editor;
  return (
    <section className="card" aria-labelledby="lines-heading">
      <h2 id="lines-heading">Positionen</h2>
      <TextBlockField
        label="Einleitung über den Positionen (optional)"
        kind="kopf"
        hint={editable ? PLATZHALTER_HINWEIS : undefined}
        value={intro}
        onChange={touch(setIntro)}
        blocks={textBlocks}
        contactId={contactId || null}
      />
      <div className="line-row with-discount head" aria-hidden="true">
        <div className="num">Menge</div>
        <div>Einheit</div>
        <div className="num">Einzelpreis</div>
        <div className="num">Rabatt</div>
        <div>USt</div>
        <div className="num">{amountLabel}</div>
        <div />
      </div>
      <SortierbarePositionen editor={editor} />
      {kindIssue && (
        <p className="field-error" role="alert" style={{ margin: 0 }}>
          {kindIssue}.
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="btn btn-dashed"
          onClick={() => {
            const last = lines[lines.length - 1];
            setLines((prev) => [...prev, emptyLine(last?.unit ?? "Std.", special ? 0 : (last?.taxRate ?? 1900))]);
            setDirty(true);
          }}
        >
          <Icon name="plus" size={16} /> Position hinzufügen
        </button>
        {articles.length > 0 && <CatalogCombobox articles={articles} onPick={insertArticle} />}
      </div>
      <Field
        label="Gesamtrabatt (optional)"
        error={discountIssue}
        hint={
          discountIssue
            ? undefined
            : `Auf die Summe der Positionen nach ihren Rabatten, je Steuersatz anteilig; ein Betrag gilt ${grossPrices ? "brutto" : "netto"}. Skonto bleibt davon getrennt.`
        }
      >
        {(control) => <input {...control} value={discountText} placeholder="z. B. 5 % oder 100,00" onChange={(e) => touch(setDiscountText)(e.target.value)} />}
      </Field>
      <TextBlockField
        label={quote ? "Hinweis auf dem Angebot (optional)" : "Hinweis auf der Rechnung (optional)"}
        kind="fuss"
        hint={editable ? PLATZHALTER_HINWEIS : undefined}
        value={note}
        onChange={touch(setNote)}
        blocks={textBlocks}
        contactId={contactId || null}
      />
      {!quote && <PropertyRetentionField checked={propertyRetention} onChange={touch(setPropertyRetention)} inherited={!editable} />}
      <ArbeitskostenField checked={arbeitskostenAusweisen} onChange={setArbeitskostenAusweisen} />
      {editable && (
        <p className="small muted" style={{ margin: 0 }}>
          Platzhalter in Einleitung und Hinweis, eingesetzt in der Vorschau und beim Festschreiben:{" "}
          {Object.entries(BELEG_PLATZHALTER)
            .map(([key, label]) => `{${key}} (${label})`)
            .join(", ")}
          .
        </p>
      )}
    </section>
  );
}

/** Im Angebot wandert eine Hauptposition mit ihren Alternativen (#358) */
const angebotsBlock = (list: LineState[], i: number) =>
  continuesQuoteBlock(
    list.map((l) => l.kind),
    i,
  );

/** Die Positionen, mit Griff zum Verschieben (useSortableList) */
function SortierbarePositionen({ editor }: { editor: InvoiceEditorModel }) {
  const { lines, parsed, quote, setDirty, setLines } = editor;
  // Zwischensummen wie auf dem Blatt (#2084); eine unvollständige Position macht ihre Summe unbestimmt (NaN, angezeigt als „–“)
  const subtotals = lineSubtotals(
    parsed,
    (p) => (p.valid ? discountedLineAmount(p) : Number.NaN),
    (p) => !quote || p.kind === null,
  );
  const alone = aloneInBundle(parsed);
  const sortierung = useSortableList({
    items: lines,
    keyOf: (line) => line.key,
    setItems: (update) => {
      setLines(update);
      setDirty(true);
    },
    continuesBlock: quote ? angebotsBlock : undefined,
  });
  return (
    <SortableList list={sortierung}>
      {sortierung.blocks.map((block) => (
        <SortableBlock key={block.id} list={sortierung} block={block}>
          {(griff) =>
            lines
              .slice(block.start, block.start + block.length)
              .map((line, i) => (
                <EditorLineRow
                  key={line.key}
                  editor={editor}
                  line={line}
                  index={block.start + i}
                  subtotal={subtotals[block.start + i] ?? null}
                  alone={alone.has(block.start + i)}
                  griff={griffFuer(sortierung, block, i === 0 ? griff : null)}
                />
              ))
          }
        </SortableBlock>
      ))}
    </SortableList>
  );
}

/** Griff vorn in der Zeile; ohne, solange es nur einen Block gibt und nichts zu verschieben ist */
function griffFuer(list: SortableListModel, block: SortableListBlock, griff: Griff | null): ReactNode {
  return list.blocks.length > 1 ? <PositionGriff list={list} block={block} griff={griff} /> : null;
}

/** Am Feld selbst, damit Screenreader ihn mit Einleitung und Hinweis vorlesen; die Liste steht unter den Positionen */
const PLATZHALTER_HINWEIS = "Platzhalter wie {nummer}, {betrag} oder {iban} setzt Haben in der Vorschau und beim Festschreiben ein; Liste unten.";

/** aria-Attribute einer Zelle der Position; rot schon vor der Meldung, sobald die Position verlassen wurde */
function zellenFehler(editor: InvoiceEditorModel, line: LineState) {
  const fehler = positionsFehler(line);
  const meldung = (feld: PositionsFeld) => editor.error(positionsSchluessel(line.key, feld));
  return { meldung, zelle: (feld: PositionsFeld) => zellenAttribute(meldung, line.key, feld, editor.showError(line.key) && fehler[feld] !== null) };
}

function EditorLineRow(props: { editor: InvoiceEditorModel; line: LineState; index: number; subtotal: number | null; alone: boolean; griff: ReactNode }) {
  const { editor, line, index, subtotal, alone, griff } = props;
  const { amountLabel, markTouched, parsed, quote, special, taxDetails, taxTreatment, units, updateLine } = editor;
  const p = parsed[index]!;
  const { meldung, zelle } = zellenFehler(editor, line);
  const rateOptions = lineRateOptions(taxTreatment, taxDetails?.foreignPlace?.country, line.taxRate);
  return (
    <div className="line-row with-discount">
      {line.heading !== null && <LineHeading index={index} value={line.heading} onChange={(heading) => updateLine(line.key, { heading })} />}
      <LineTitle editor={editor} line={line} index={index} beschreibung={zelle("beschreibung")} griff={griff} />
      <FormattedTextarea
        className="line-detail"
        rows={line.detail ? Math.min(6, line.detail.split("\n").length) : 1}
        placeholder="Text zur Position (optional, mehrzeilig)"
        aria-label={`Text zu Position ${index + 1} (optional)`}
        value={line.detail}
        maxLength={LINE_DETAIL_MAX}
        onChange={(e) => updateLine(line.key, { detail: e.target.value })}
      />
      <LineCell label="Menge">
        <input
          className="num"
          inputMode="decimal"
          aria-label={`Menge Position ${index + 1}`}
          value={line.quantity}
          onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
          onBlur={() => markTouched(line.key)}
          {...zelle("menge")}
        />
      </LineCell>
      <LineCell label="Einheit">
        {/* biome-ignore lint/plugin: Zeile einer Positionstabelle: Spaltenkopf und aria-label benennen die Zelle, ein Feldname je Zelle gäbe jeder Zeile eine Hülle `.field` */}
        <select aria-label={`Einheit Position ${index + 1}`} value={line.unit} onChange={(e) => updateLine(line.key, { unit: e.target.value })}>
          {unitOptions(units, line.unit).map((unit) => (
            <option key={unit}>{unit}</option>
          ))}
        </select>
      </LineCell>
      <LineCell label="Einzelpreis">
        <input
          className="num"
          inputMode="decimal"
          aria-label={`Einzelpreis Position ${index + 1} in Euro`}
          value={line.unitPrice}
          placeholder="0,00"
          onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })}
          onBlur={() => markTouched(line.key)}
          {...zelle("einzelpreis")}
        />
      </LineCell>
      <LineCell label="Rabatt">
        <input
          className="num"
          value={line.discount}
          placeholder="–"
          autoComplete="off"
          aria-label={`Rabatt Position ${index + 1}, Prozent oder Betrag`}
          {...zelle("rabatt")}
          onChange={(e) => updateLine(line.key, { discount: e.target.value })}
          onBlur={() => markTouched(line.key)}
        />
      </LineCell>
      <LineCell label="USt">
        {/* biome-ignore lint/plugin: Zeile einer Positionstabelle: Spaltenkopf und aria-label benennen die Zelle, ein Feldname je Zelle gäbe jeder Zeile eine Hülle `.field` */}
        <select
          aria-label={`Steuersatz Position ${index + 1}`}
          value={line.taxRate}
          disabled={special}
          onChange={(e) => updateLine(line.key, { taxRate: rateOptions.find((rate) => String(rate) === e.target.value) ?? line.taxRate })}
        >
          {rateOptions.map((rate) => (
            <option key={rate} value={rate}>
              {rateLabel(rate)}
            </option>
          ))}
        </select>
      </LineCell>
      <LineAmount label={amountLabel}>{p.valid ? formatEuro(discountedLineAmount(p)) : "–"}</LineAmount>
      <LineActions editor={editor} line={line} index={index} p={p} />
      {line.hidePrice && <LineHiddenPrice quote={quote} alone={alone} />}
      <PositionsMeldungen meldung={meldung} lineKey={line.key} />
      {line.subtotalAfter && <LineSubtotal amount={subtotal} />}
    </div>
  );
}

/** Artikelnummer, Beschreibung mit Artikelsuche und im Angebot die Art der Position */
function LineTitle({
  editor,
  line,
  index,
  beschreibung,
  griff,
}: {
  editor: InvoiceEditorModel;
  line: LineState;
  index: number;
  beschreibung: ReturnType<typeof zellenAttribute>;
  griff: ReactNode;
}) {
  const { arbeitskostenAusweisen, articles, markTouched, openNewArticle, pickArticle, quote, updateLine } = editor;
  const selects = [quote && "with-kind", arbeitskostenAusweisen && (quote ? "with-art" : "with-kind"), griff && "with-griff"].filter(Boolean).join(" ");
  return (
    <div className={selects ? `line-title ${selects}` : "line-title"}>
      {griff}
      <input
        className="line-item"
        placeholder="Art.-Nr."
        aria-label={`Artikelnummer Position ${index + 1} (optional)`}
        value={line.itemNumber}
        maxLength={ITEM_NUMBER_MAX}
        autoComplete="off"
        onChange={(e) => updateLine(line.key, { itemNumber: e.target.value })}
      />
      <ArticleCombobox
        label={`Beschreibung Position ${index + 1}`}
        placeholder={`Beschreibung Position ${index + 1}`}
        value={line.description}
        articles={articles}
        invalid={beschreibung["aria-invalid"] === true}
        describedBy={beschreibung["aria-describedby"]}
        onInput={(description) => updateLine(line.key, { description })}
        onPick={(article) => pickArticle(line.key, article)}
        onCreate={(description) => openNewArticle(line, description)}
        onBlur={() => markTouched(line.key)}
      />
      {arbeitskostenAusweisen && (
        <LineArbeitskosten index={index} value={line.arbeitskosten} onChange={(arbeitskosten) => updateLine(line.key, { arbeitskosten })} />
      )}
      {quote && <LineKind index={index} kind={line.kind} onKind={(value) => updateLine(line.key, { kind: value })} />}
    </div>
  );
}

/**
 * Als Artikel speichern und Entfernen. Steht die Position schon im Katalog, fehlt „Als Artikel speichern“; stimmt sie
 * nicht, meldet der Knopf die Fehler an ihren Feldern. An der einzigen Position fehlt „Entfernen“ (DESIGN.md, Gesperrte
 * Knöpfe)
 */
function LineActions({ editor, line, index, p }: { editor: InvoiceEditorModel; line: LineState; index: number; p: InvoiceEditorModel["parsed"][number] }) {
  const { articles, busy, grossPrices, lines, pruefePosition, setDirty, setLines, storeAsArticle, updateLine } = editor;
  const inCatalog = articles.some(
    (a) =>
      sameText(a.description, p.description) &&
      sameText(a.detail, p.detail) &&
      a.number === p.itemNumber &&
      a.unitPrice === p.unitPrice &&
      a.unit === p.unit &&
      a.priceIncludesTax === grossPrices,
  );
  return (
    <div className="line-actions">
      {!inCatalog && (TAX_RATES as readonly number[]).includes(p.taxRate) && (
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={`Position ${index + 1} als Artikel speichern`}
          disabled={busy}
          onClick={() => pruefePosition(line.key) && storeAsArticle(p)}
        >
          <Icon name="bookmark" size={16} />
        </button>
      )}
      {lines.length > 1 ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-danger"
          aria-label={`Position ${index + 1} entfernen`}
          onClick={() => {
            setLines((prev) => prev.filter((l) => l.key !== line.key));
            setDirty(true);
          }}
        >
          <Icon name="close" size={16} />
        </button>
      ) : (
        // Leerer Platz statt „Entfernen“, damit „Als Artikel speichern“ an seiner Stelle bleibt
        <span className="btn-icon" aria-hidden="true" />
      )}
      <MoreActionsMenu label={`Gliederung von Position ${index + 1}`} items={lineLayoutActions(line, (patch) => updateLine(line.key, patch))} ghost />
    </div>
  );
}
