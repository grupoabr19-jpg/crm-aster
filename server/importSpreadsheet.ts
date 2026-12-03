import * as XLSX from "xlsx";
import { getDefaultOrganization, getPool, importProductionOrders, importStructuredContacts } from "./db";
import type { Pool } from "pg";

const sourceColumns = {
  production: ["pedido", "cliente", "itemdopa", "qtdpedido"],
  inactive: ["codcliente", "nomedocliente", "regiao"],
  reference: ["codigodocliente", "nomerazaosocial", "cnpj", "cep", "endereco"],
} as const;

export function previewDataSource(input: {
  source: "production" | "inactive" | "routes" | "reference";
  contentBase64: string;
}) {
  const workbook = XLSX.read(Buffer.from(input.contentBase64, "base64"), {
    type: "buffer",
    sheetRows: 2,
  });
  const sheets = input.source === "reference" && workbook.SheetNames.length > 1
    ? workbook.SheetNames.filter(name => name === "Base de clientes") : workbook.SheetNames;
  if (!sheets.length) throw new Error("A aba Base de clientes não foi encontrada.");
  return sheets.map(name => {
    const sheet = workbook.Sheets[name];
    const [firstRow = []] = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
    const headers = firstRow.filter(value => value != null).map(String);
    const normalized = new Set(headers.map(header =>
      header.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""),
    ));
    const range = sheet["!fullref"] || sheet["!ref"];
    const rows = range ? XLSX.utils.decode_range(range).e.r - XLSX.utils.decode_range(range).s.r : 0;
    const missing = input.source === "routes" ? [] : sourceColumns[input.source].filter(column => !normalized.has(column));
    return { name, headers, rows, missing, verified: input.source !== "routes" && rows > 0 && missing.length === 0 };
  });
}

export async function listWorkbookImports() {
  const pool: Pool | null = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const org = await getDefaultOrganization();
  const result = await pool.query<{
    id: string; source_name: string; total_rows: number; imported_rows: number;
    error_rows: number; created_at: Date;
  }>(`SELECT id, source_name, total_rows, imported_rows, error_rows, created_at
      FROM import_batches WHERE organization_id = $1 AND source_type IN ('workbook', 'workbook_production', 'customer_reference')
      ORDER BY created_at DESC LIMIT 25`, [org.id]);
  return result.rows;
}

export async function importWorkbook(input: { fileName: string; contentBase64: string }) {
  const workbook = XLSX.read(Buffer.from(input.contentBase64, "base64"), { type: "buffer", cellDates: true });
  if (!workbook.SheetNames.length) throw new Error("A planilha não possui abas válidas");
  const production = /produ[cç][aã]o|pedido|faturamento/i.test(input.fileName);
  const pool: Pool | null = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const org = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM organizations WHERE id = $1 FOR NO KEY UPDATE", [org.id]);
    const batch = await client.query<{ id: string }>(
      "INSERT INTO import_batches (organization_id, source_type, source_name) VALUES ($1, $2, $3) RETURNING id",
      [org.id, production ? "workbook_production" : "workbook", input.fileName],
    );
    const batchId = batch.rows[0].id;
    let contacts = 0;
    let orders = 0;
    let totalRows = 0;
    const rejected: { sheet: string; rowNumber: number; message: string }[] = [];
    for (const name of workbook.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[name], { defval: null });
      totalRows += rows.length;
      if (!rows.length) continue;
      const source = `${input.fileName} · ${name}`;
      const result = await importStructuredContacts(rows, source, client);
      contacts += result.importedRows;
      for (const error of result.rejected) {
        rejected.push({ sheet: name, ...error });
        await client.query(
          "INSERT INTO import_errors (batch_id, row_number, message) VALUES ($1, $2, $3)",
          [batchId, error.rowNumber, `${name}: ${error.message}`],
        );
      }
      if (production) {
        orders += (await importProductionOrders(rows, source, client)).importedRows;
      }
    }
    await client.query(`UPDATE import_batches SET status = 'completed', completed_at = NOW(),
      total_rows = $2, imported_rows = $3, error_rows = $4 WHERE id = $1`,
      [batchId, totalRows, contacts, rejected.length]);
    await client.query("COMMIT");
    return { sourceKind: production ? "production" : "contacts", sheets: workbook.SheetNames.length, contacts, orders, rejected };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
