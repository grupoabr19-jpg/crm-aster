import * as XLSX from "xlsx";
import { getDefaultOrganization, getPool } from "./db";
import type { Pool } from "pg";

const columns = ["Código do cliente", "Nome / Razão Social", "CNPJ", "CEP", "Endereço"];
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export async function importCustomerReference({ fileName, contentBase64 }: {
  fileName: string;
  contentBase64: string;
}) {
  const workbook = XLSX.read(Buffer.from(contentBase64, "base64"), { type: "buffer", sheetRows: 30_002 });
  const sheet = workbook.Sheets["Base de clientes"] ?? (workbook.SheetNames.length === 1 ? workbook.Sheets[workbook.SheetNames[0]] : undefined);
  if (!sheet) throw new Error("A aba Base de clientes não foi encontrada.");
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, blankrows: true });
  const [headers = [], ...data] = rows;
  const indexes = columns.map(column => headers.findIndex(header => normalize(header ?? "") === normalize(column)));
  if (indexes.some(index => index < 0) || !data.length || data.length > 30_000) {
    throw new Error("Confira o cabeçalho e o limite de 30 mil linhas da Base de clientes.");
  }
  const input = data.flatMap((row, index) => {
    if (!row.some(value => value?.trim())) return [];
    const [code, name, document, postalCode, address] = indexes.map(column => row[column]?.trim() ?? "");
    return [{
      row_number: index + 2, code, name, cnpj: document.replace(/\D/g, ""),
      postal_code: postalCode.replace(/\D/g, ""), address,
    }];
  });
  if (!input.length) throw new Error("A Base de clientes está vazia.");

  const pool: Pool | null = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const org = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM organizations WHERE id = $1 FOR NO KEY UPDATE", [org.id]);
    const batch = await client.query<{ id: string }>(
      `INSERT INTO import_batches (organization_id, source_type, source_name, total_rows)
       VALUES ($1, 'customer_reference', $2, $3) RETURNING id`, [org.id, fileName, input.length],
    );
    const batchId = batch.rows[0].id;
    await client.query(`
      CREATE TEMP TABLE reference_rows ON COMMIT DROP AS
      WITH source AS (
        SELECT *, count(*) OVER (PARTITION BY upper(code)) AS code_count,
                  count(*) OVER (PARTITION BY cnpj) AS cnpj_count
        FROM jsonb_to_recordset($1::jsonb) AS s(row_number int, code text, name text, cnpj text, postal_code text, address text)
      ), existing AS (
        SELECT id, upper(trim(external_code)) AS code, regexp_replace(cnpj, '[^0-9]', '', 'g') AS cnpj
        FROM contacts WHERE organization_id = $2
      ), matches AS (
        SELECT s.row_number, e.id FROM source s JOIN existing e ON e.cnpj = s.cnpj AND s.cnpj <> ''
        UNION
        SELECT s.row_number, e.id FROM source s JOIN existing e ON e.code = upper(s.code) AND s.code <> ''
      ), resolved AS (
        SELECT row_number, count(*) AS matches, (array_agg(id))[1] AS contact_id
        FROM matches GROUP BY row_number
      )
      SELECT s.*, r.contact_id,
        CASE
          WHEN s.code = '' OR length(s.code) > 80 OR s.name = '' THEN 'Código ou nome inválido.'
          WHEN s.cnpj !~ '^[0-9]{14}$' OR s.cnpj = repeat(left(s.cnpj, 1), 14) THEN 'CNPJ inválido.'
          WHEN s.code_count > 1 OR s.cnpj_count > 1 THEN 'Código ou CNPJ repetido na planilha.'
          WHEN r.matches > 1 THEN 'Código e CNPJ apontam para cadastros diferentes ou duplicados.'
          WHEN count(r.contact_id) OVER (PARTITION BY r.contact_id) > 1 AND r.contact_id IS NOT NULL THEN 'Mais de uma linha aponta para o mesmo cadastro.'
          WHEN coalesce(e.cnpj, '') NOT IN ('', s.cnpj) THEN 'O código já está associado a outro CNPJ.'
          WHEN coalesce(e.code, '') NOT IN ('', upper(s.code)) THEN 'O CNPJ já está associado a outro código.'
        END AS error
      FROM source s LEFT JOIN resolved r USING (row_number) LEFT JOIN existing e ON e.id = r.contact_id
    `, [JSON.stringify(input), org.id]);
    await client.query(`
      INSERT INTO import_errors (batch_id, row_number, message)
      SELECT $1, row_number, error FROM reference_rows WHERE error IS NOT NULL
    `, [batchId]);
    await client.query(`
      UPDATE contacts c SET external_code = r.code, cnpj = r.cnpj,
        legal_name = r.name, postal_code = CASE WHEN length(r.postal_code) = 8 THEN r.postal_code ELSE c.postal_code END,
        address = COALESCE(NULLIF(r.address, ''), c.address), source_batch_id = $1, updated_at = NOW()
      FROM reference_rows r WHERE r.error IS NULL AND c.id = r.contact_id
    `, [batchId]);
    await client.query(`
      INSERT INTO contacts (organization_id, external_code, cnpj, display_name, legal_name, postal_code, address, source_kind, source_batch_id)
      SELECT $1, code, cnpj, name, name, CASE WHEN length(postal_code) = 8 THEN postal_code END,
        NULLIF(address, ''), 'customer_reference', $2 FROM reference_rows WHERE error IS NULL AND contact_id IS NULL
    `, [org.id, batchId]);
    const report = await client.query<{ imported: number; rejected: number }>(`
      SELECT count(*) FILTER (WHERE error IS NULL)::int AS imported,
             count(*) FILTER (WHERE error IS NOT NULL)::int AS rejected FROM reference_rows
    `);
    const counts = report.rows[0];
    await client.query(`
      UPDATE import_batches SET status = 'completed', completed_at = NOW(), imported_rows = $2, error_rows = $3 WHERE id = $1
    `, [batchId, counts.imported, counts.rejected]);
    await client.query("COMMIT");
    return { batchId, ...counts };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
