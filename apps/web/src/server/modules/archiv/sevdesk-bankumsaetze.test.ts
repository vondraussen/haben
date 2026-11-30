import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import accountFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account.json" with { type: "json" };
import transactionFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account-transaction.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #472: alle Bankumsätze aus sevDesk ins Archiv, auch ohne Zuordnung, jeder einmal, ohne Tage, die Haben selbst führt
describe.skipIf(!testDatabaseUrl)("sevDesk-Bankumsätze (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  const IBAN = "DE89370400440532013000";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let exportBank: typeof import("./export-legacy-bank.ts");
  let transactionsStatus = 200;
  // Das Hauptkonto bekommt eine echte IBAN, damit Haben es seinem Bankkonto zuordnen kann
  const accounts = accountFixture.objects.map((a) => (a.id === "601" ? { ...a, iban: IBAN } : a));

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    exportBank = await import("./export-legacy-bank.ts");
    const importPkg = await import("@haben/import");
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, method, list }) => {
            expect(method).toBe("GET");
            if (path === "/CheckAccount") return list(accounts);
            if (path === "/CheckAccountTransaction")
              return transactionsStatus === 200 ? list(transactionFixture.objects) : json({ error: { message: "kaputt" } }, transactionsStatus);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const archived = () => sql<{ external_id: string; amount: number; status: string; transfer_id: string | null }[]>`
    select external_id, amount, status, transfer_id from legacy_bank_transactions order by external_id`;

  it("meldet einen fehlgeschlagenen Abruf der Umsätze und bricht den Umzug nicht ab", async () => {
    transactionsStatus = 500;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed.map((f) => f.number)).toContain("Bankumsätze");
    expect(await archived()).toEqual([]);
    transactionsStatus = 200;
  });

  it("archiviert jeden Umsatz aller Konten, auch offene, private und Umbuchungen, mit der unveränderten Antwort", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const rows = await archived();
    expect(rows).toHaveLength(transactionFixture.objects.length);
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(["100", "200", "300", "350", "400"]));
    expect(rows.find((r) => r.external_id === "7113")).toMatchObject({ amount: 4200, transfer_id: "7114" });
    const [raw] = await sql<{ raw: unknown }[]>`select raw from legacy_bank_transactions where external_id = '7102'`;
    expect(raw!.raw).toEqual(transactionFixture.objects.find((t) => t.id === "7102"));
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskBank).toEqual({ imported: rows.length, known: 0, accounts: 5 });
  });

  it("legt bei einem zweiten Abruf keinen Umsatz doppelt an", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(await archived()).toHaveLength(transactionFixture.objects.length);
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskBank).toMatchObject({ imported: 0, known: transactionFixture.objects.length });
  });

  it("bietet ein Jahr, aus dem nur Bankumsätze aus sevDesk stammen, im Jahresexport an", async () => {
    // 7108 und die beiden Umsätze vom 09.10.2024 sind die einzigen Daten aus 2024
    const exporter = await import("./export.ts");
    expect(await exporter.exportYears(new Date("2026-10-02T10:00:00Z"))).toContain(2024);
  });

  it("sperrt die Archivzeilen gegen Ändern, Löschen und Leeren", async () => {
    await expect(sql`update legacy_bank_transactions set amount = 1 where external_id = '7102'`).rejects.toThrow();
    await expect(sql`delete from legacy_bank_transactions where external_id = '7102'`).rejects.toThrow();
    await expect(sql`truncate legacy_bank_transactions`).rejects.toThrow();
  });

  it("nimmt ins Jahresarchiv nur Tage, die Haben nicht selbst führt, für Bank (IBAN) und PayPal", async () => {
    const ids = async (year: number) => {
      const file = await exportBank.legacyBankFile(year);
      return file ? [...new TextDecoder().decode(file.content as Uint8Array).matchAll(/;(71\d\d);\d+;sevDesk;/g)].map((m) => m[1]) : [];
    };
    const vorher = await ids(2025);
    expect(vorher).toEqual(expect.arrayContaining(["7101", "7102", "7106", "7110", "7111", "7115"]));

    const [bank] = await sql`insert into bank_accounts (name, iban) values ('Geschäftskonto', ${IBAN}) returning id`;
    const [paypal] = await sql`insert into bank_accounts (name, purpose, provider) values ('PayPal', 'zahlungsdienstleister', 'paypal') returning id`;
    for (const [konto, datum, n] of [
      [bank!.id, "2025-11-03", 1],
      [paypal!.id, "2025-11-30", 2],
    ] as const) {
      const [imp] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
        values (${konto}, ${`abruf-${n}.json`}, ${String(n).repeat(64)}, 'enablebanking', 1, 0) returning id`;
      await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
        values (${konto}, ${imp!.id}, ${datum}, -100, 'Umsatz', ${`umsatz-${n}`})`;
    }

    const nachher = await ids(2025);
    // Ab dem 03.11. führt Haben das Hauptkonto, ab dem 30.11. PayPal
    for (const weg of ["7101", "7102", "7115", "7110"]) expect(nachher).not.toContain(weg);
    for (const bleibt of ["7106", "7107", "7111", "7103"]) expect(nachher).toContain(bleibt);
    expect(nachher).toHaveLength(vorher.length - 4);
    // Ein ausgeschlossenes Konto führt Haben nicht: dann zählen wieder die Umsätze aus sevDesk
    await sql`update bank_accounts set excluded_at = now() where id = ${bank!.id}`;
    expect(await ids(2025)).toEqual(expect.arrayContaining(["7101", "7102", "7115"]));
  });
});
