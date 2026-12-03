import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { createSpreadsheetImporter, runInput } from "../server/spreadsheetImport";
import type { ImportRecord, ImportMode } from "../shared/spreadsheet";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL ausente");
  const schema = `import_test_${randomUUID().replace(/-/g, "")}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema},public` });
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`); created = true;
    for (const migration of ["0001_crm_data_foundation", "0004_commercial_core", "0006_quotes_orders", "0008_reactivation_quotes", "0015_contact_business_fields", "0019_radar_comercial_integration", "0020_spreadsheet_runs", "0021_production_line_identity", "0022_commercial_territories", "0023_route_leads_and_visit_outcomes", "0024_conversation_sla_and_routing", "0025_radar_intelligence", "0026_route_lifecycle", "0027_visit_agenda_and_arrival", "0028_route_message_dispatches", "0029_post_sale_and_reactivation", "0030_ai_decisions", "0031_audit_log", "0032_prospect_discovery"]) {
      await pool.query(readFileSync(`drizzle/${migration}.sql`, "utf8"));
    }
    const org = (await pool.query("INSERT INTO organizations(name) VALUES('Import test') RETURNING id")).rows[0].id;
    const importer = createSpreadsheetImporter(pool, org);
    const execute = async (mode: ImportMode, values: ImportRecord["values"][], extra = {}) => {
      const id = randomUUID();
      const mapping = Object.fromEntries([...new Set(values.flatMap(v => Object.keys(v)))].map((key, index) => [key, index]));
      const config = runInput.parse({ id, fileName: "test.xlsx", sheet: "Dados", mode, mapping, totalRows: values.length, headerRow: 0, ...extra });
      await importer.start(config, "integration-test");
      const input = { runId: id, index: 0, rows: values.map((values, i) => ({ rowNumber: i + 2, values })) };
      const result = await importer.chunk(input);
      return { result, id, input, config };
    };
    const base = await execute("base", [
      { code: "001", name: "Cliente Um", city: "São Paulo", state: "SP", lastPurchase: "2026-01-01" },
      { code: "002", name: "Cliente Dois", city: "Campinas", state: "SP" },
      { code: "003", name: "Protegido", city: "Campinas", state: "SP" },
      { code: "", name: "Inválido" },
    ]);
    assert.equal(base.result.counts.created, 3); assert.equal(base.result.counts.rejected, 1);
    assert.deepEqual(await importer.chunk(base.input), base.result);
    await assert.rejects(() => importer.chunk({ ...base.input, rows: base.input.rows.map((row, index) => index ? row : { ...row, values: { ...row.values, name: "Mudou" } }) }), /outro conteúdo/);
    const repeated = await execute("base", base.input.rows.slice(0, 3).map(row => row.values));
    assert.equal(repeated.result.counts.unchanged, 3);
    await pool.query("UPDATE contacts SET status='active_outside_base' WHERE external_code='003'");
    const protection = await execute("base", [{ code: "003", name: "Não sobrescrever", lastPurchase: "2026-11-01" }]);
    assert.equal(protection.result.counts.protected, 1);
    const billing = await execute("billing", [{ code: "001", order: "PV-1", amount: "1.234,56", weight: "250,5", lastPurchase: "2026-11-01", item: "A" }]);
    assert.equal(billing.result.counts.ordersValidated, 1);
    const conflict = await execute("billing", [{ code: "002", order: "PV-1", amount: 999 }]);
    assert.equal(conflict.result.counts.conflicts, 1);
    const unsafe = await execute("billing", [{ name: "Cliente Um", order: "PV-2", amount: 3 }]);
    assert.equal(unsafe.result.counts.unmatched, 1);
    const matched = await execute("billing", [{ name: "Cliente Um", city: "São Paulo", state: "SP", order: "PV-2", amount: 100, lastPurchase: "2026-11-02" }]);
    assert.equal(matched.result.counts.byName, 1);
    const reimport = await execute("billing", [{ code: "001", order: "PV-1", amount: "1.234,56", weight: "250,5", lastPurchase: "2026-11-01", item: "A" }]);
    assert.equal(reimport.result.counts.unchanged, 1);
    const split = await execute("billing", [
      { code: "001", order: "PV-SPLIT", item: "A", invoice: "NF-1", quantity: 1, amount: 100, weight: 10 },
      { code: "001", order: "PV-SPLIT", item: "A", invoice: "NF-1", quantity: 2, amount: 200, weight: 20 },
    ]);
    assert.equal(split.result.counts.ordersValidated, 2);
    assert.equal((await pool.query("SELECT count(*)::int total FROM production_import_lines WHERE order_number='PV-SPLIT'")).rows[0].total, 2);
    const customer = (await pool.query("SELECT * FROM contacts WHERE external_code='001'")).rows[0];
    assert.equal(customer.raw_data.import_metrics.historicalAmount, 1634.56);
    const margin = await execute("margin", [{ code: "001", name: "Não sobrescrever", marginPercent: "32,5", marginAmount: "R$ 500,00" }], { marginThreshold: 30, marginBoost: 15 });
    assert.equal(margin.result.counts.updated, 1);
    const afterMargin = (await pool.query("SELECT * FROM contacts WHERE external_code='001'")).rows[0];
    assert.equal(afterMargin.display_name, "Cliente Um"); assert.equal(afterMargin.raw_data.import_metrics.marginBoost, 15);
    assert.equal(afterMargin.status, customer.status);
    const forms = await execute("form", [{ code: "002", operator: "Teste", completedAt: "01/11/2026 10:30", outcome: "Reativado", potentialAmount: "R$ 300,00 a confirmar" }, { code: "003", outcome: "Reativado" }]);
    assert.equal(forms.result.counts.responses, 1); assert.equal(forms.result.counts.reactivated, 1); assert.equal(forms.result.counts.protected, 1);
    const formsAgain = await execute("form", [{ code: "002", operator: "Teste", completedAt: "01/11/2026 10:30", outcome: "Reativado", potentialAmount: "R$ 300,00 a confirmar" }]);
    assert.equal(formsAgain.result.counts.unchanged, 1);
    const many = Array.from({ length: 2002 }, (_, i) => ({ rowNumber: i + 2, values: { code: `B${i}`, name: i === 2001 ? "FailBatch" : `Batch ${i}` } }));
    const id = randomUUID();
    await importer.start(runInput.parse({ id, fileName: "lotes.csv", sheet: "Dados", mode: "base", totalRows: 2002, mapping: { code: 0, name: 1 }, headerRow: 0, fullBase: true }), "test");
    await importer.chunk({ runId: id, index: 0, rows: many.slice(0, 2000) });
    await pool.query(`CREATE FUNCTION inject_import_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.display_name='FailBatch' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER injected_failure BEFORE INSERT ON contacts FOR EACH ROW EXECUTE FUNCTION inject_import_failure()`);
    await assert.rejects(() => importer.chunk({ runId: id, index: 1, rows: many.slice(2000) }), /injected failure/);
    assert.equal((await pool.query("SELECT count(*)::int AS total FROM contacts WHERE external_code='B2000'")).rows[0].total, 0);
    const partial = await importer.report(id); assert.equal(partial.counts.created, 2000); assert.equal(partial.failures.length, 1); assert.equal(partial.status, "processing");
    await pool.query("DROP TRIGGER injected_failure ON contacts");
    await importer.chunk({ runId: id, index: 1, rows: many.slice(2000) });
    const report = await importer.report(id); assert.equal(report.counts.created, 2002); assert.equal(report.status, "completed"); assert.equal(report.failures.length, 0);
    assert.equal((await pool.query("SELECT count(*)::int AS total FROM contacts WHERE external_code='003' AND status='active_outside_base'")).rows[0].total, 1);
    const duplicate = await execute("base", [{ code: "DUP", name: "Primeiro" }, { code: "DUP", name: "Segundo" }]);
    assert.equal(duplicate.result.counts.created, 1); assert.equal(duplicate.result.counts.conflicts, 1);
    const otherOrg = (await pool.query("INSERT INTO organizations(name) VALUES('Isolada') RETURNING id")).rows[0].id;
    await assert.rejects(() => createSpreadsheetImporter(pool, otherOrg).report(id), /não encontrada/);
    console.log("PASS: base, rejeição por linha, replay, conteúdo conflitante, proteção, faturamento, pedido divergente, correspondência segura, reimportação, margem, formulários, isolamento e rollback/retomada de 2.002 linhas.");
  } finally {
    await pool.end();
    if (created && /^import_test_[a-f0-9]{32}$/.test(schema)) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
