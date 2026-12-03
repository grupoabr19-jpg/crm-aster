import { createHash } from "node:crypto";
import { z } from "zod";
import type { Pool, PoolClient } from "pg";
import { getDefaultOrganization, getPool } from "./db";
import { dateValue, emptyCounts, fieldAliases, mappingErrors, normalizeHeader, normalizeRecord, type BatchResult, type ImportField, type ImportRecord } from "../shared/spreadsheet";
import { geocodeContacts } from "./contactGeocoding";
import { syncCommercialTerritories } from "./territorySync";

const fields = Object.keys(fieldAliases) as [ImportField, ...ImportField[]];
export const runInput = z.object({
  id: z.string().uuid(), fileName: z.string().trim().min(1).max(255), sheet: z.string().min(1).max(255),
  mode: z.enum(["base", "billing", "margin", "form"]), totalRows: z.number().int().min(1).max(500_000),
  mapping: z.record(z.string(), z.number().int().min(0).max(2000)), headerRow: z.number().int().min(0).max(999),
  fullBase: z.boolean().default(false), marginThreshold: z.number().min(-100).max(100).nullable().default(null),
  marginBoost: z.number().min(0).max(100).default(10),
});
export const chunkInput = z.object({
  runId: z.string().uuid(), index: z.number().int().min(0),
  rows: z.array(z.object({ rowNumber: z.number().int().min(1), values: z.partialRecord(z.enum(fields), z.union([z.string().max(10000), z.number().finite(), z.boolean(), z.null()])) })).min(1).max(2000),
});
type RunConfig = z.infer<typeof runInput>;
type Contact = Record<string, any> & { id: string; external_code: string | null; display_name: string; raw_data: Record<string, any> | null };
const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
};
const hash = (value: unknown) => createHash("sha256").update(stable(value)).digest("hex");
export const protectedCustomer = (contact: Contact) => {
  const states = [contact.status, contact.reactivation_status, contact.raw_data?.status].map(normalizeHeader);
  return states.some(state => ["ativoforadabase", "ativoforabase", "activeoutsidebase", "activeoffbase"].includes(state))
    || [contact.raw_data?.activeOutsideBase, contact.raw_data?.active_outside_base].some(value => String(value).toLowerCase() === "true");
};
class RowIssue extends Error { constructor(message: string, readonly kind: "error" | "conflict" | "unmatched" = "error") { super(message); } }
const text = (value: unknown) => String(value ?? "");
const dateOnly = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : text(value).slice(0, 10);
const productionLineKey = (values: ImportRecord["values"]) => [values.item ?? "order", values.invoice ?? "", values.quantity ?? "", values.amount ?? "", values.weight ?? ""].map(text).join(":");

export function resolveImportContact(values: ImportRecord["values"], candidates: Contact[], mode: RunConfig["mode"]) {
  const code = normalizeHeader(values.code);
  const byCode = code ? candidates.filter(c => normalizeHeader(c.external_code) === code) : [];
  if (byCode.length > 1) throw new RowIssue("Código aponta para mais de um cliente.", "conflict");
  const document = text(values.cnpj);
  const byDocument = document ? candidates.filter(c => text(c.cnpj).replace(/\D/g, "") === document) : [];
  if (byDocument.length > 1 || (byCode[0] && byDocument.some(c => c.id !== byCode[0].id))) throw new RowIssue("Código e CNPJ conflitantes.", "conflict");
  if (byCode[0]) return { contact: byCode[0], matched: "byCode" as const };
  if (mode === "base" && byDocument[0]) return { contact: byDocument[0], matched: "byCode" as const };
  if (mode === "form") return { contact: undefined, matched: "byCode" as const };
  const name = normalizeHeader(values.name);
  if (!name || (!values.city && !values.state && mode !== "margin")) return { contact: undefined, matched: "byName" as const };
  const matches = candidates.filter(c => [c.display_name, c.legal_name].some(n => normalizeHeader(n) === name)
    && (!values.city || normalizeHeader(c.city) === normalizeHeader(values.city))
    && (!values.state || normalizeHeader(c.state) === normalizeHeader(values.state)));
  if (matches.length > 1) throw new RowIssue("Nome e localização apontam para mais de um cliente.", "conflict");
  if (matches[0] && code && normalizeHeader(matches[0].external_code) && normalizeHeader(matches[0].external_code) !== code) throw new RowIssue("Nome encontrado com código diferente.", "conflict");
  return { contact: matches[0], matched: "byName" as const };
}

export function createSpreadsheetImporter(pool: Pool, organizationId: string) {
  const start = async (config: RunConfig, actor: string) => {
    const errors = mappingErrors(config.mode, config.mapping);
    if (Object.keys(config.mapping).some(field => !fields.includes(field as ImportField))) errors.push("Campo de mapeamento desconhecido.");
    if (errors.length) throw new Error(errors.join(" "));
    const digest = hash(config);
    const result = await pool.query(`INSERT INTO spreadsheet_runs(id,organization_id,actor,config,config_hash,total_rows,total_chunks)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING id`,
    [config.id, organizationId, actor, JSON.stringify(config), digest, config.totalRows, Math.ceil(config.totalRows / 2000)]);
    if (!result.rows.length) {
      const existing = await pool.query("SELECT config_hash FROM spreadsheet_runs WHERE id=$1 AND organization_id=$2", [config.id, organizationId]);
      if (existing.rows[0]?.config_hash !== digest) throw new Error("Identificador de importação já utilizado com outra configuração.");
    }
    return { id: config.id };
  };
  const report = async (id: string) => {
    const run = (await pool.query<{ id: string; actor: string; config: RunConfig; status: string; created_at: Date; completed_at: Date | null; total_rows: number; total_chunks: number }>("SELECT id,actor,config,status,created_at,completed_at,total_rows,total_chunks FROM spreadsheet_runs WHERE id=$1 AND organization_id=$2", [id, organizationId])).rows[0];
    if (!run) throw new Error("Importação não encontrada.");
    const chunks = (await pool.query<{ chunk_index: number; result: BatchResult }>("SELECT chunk_index,result FROM spreadsheet_chunks WHERE run_id=$1 ORDER BY chunk_index", [id])).rows;
    const counts = emptyCounts();
    for (const chunk of chunks) for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] += chunk.result.counts[key];
    const failures = (await pool.query(`SELECT chunk_index,message,failed_at FROM spreadsheet_failures f WHERE run_id=$1
      AND NOT EXISTS(SELECT 1 FROM spreadsheet_chunks c WHERE c.run_id=f.run_id AND c.chunk_index=f.chunk_index) ORDER BY chunk_index`, [id])).rows;
    return { ...run, id, counts, failures, completed: chunks.map(chunk => chunk.chunk_index), issues: chunks.flatMap(chunk => chunk.result.issues) };
  };
  const history = async () => (await pool.query(`SELECT id,actor,config->>'fileName' AS file_name, config->>'mode' AS mode,status,total_rows,total_chunks,created_at,
    (SELECT count(*)::int FROM spreadsheet_chunks c WHERE c.run_id=r.id) AS completed_chunks FROM spreadsheet_runs r WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 30`, [organizationId])).rows;

  const chunk = async (input: z.infer<typeof chunkInput>) => {
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("SET LOCAL statement_timeout = '120s'");
      // Serialize imports with other CRM imports and prospect creation for consistent identities.
      await connection.query("SELECT id FROM organizations WHERE id=$1 FOR NO KEY UPDATE", [organizationId]);
      const run = (await connection.query("SELECT * FROM spreadsheet_runs WHERE id=$1 AND organization_id=$2 FOR UPDATE", [input.runId, organizationId])).rows[0];
      if (!run) throw new Error("Importação não encontrada.");
      const config = run.config as RunConfig;
      const expected = input.index === run.total_chunks - 1 ? run.total_rows - input.index * 2000 : 2000;
      if (input.index >= run.total_chunks || input.rows.length !== expected) throw new Error("Tamanho ou número do lote inválido.");
      if (new Set(input.rows.map(row => row.rowNumber)).size !== input.rows.length) throw new Error("Linhas repetidas no lote.");
      const digest = hash(input.rows);
      const previous = (await connection.query("SELECT payload_hash,result FROM spreadsheet_chunks WHERE run_id=$1 AND chunk_index=$2", [input.runId, input.index])).rows[0];
      if (previous) {
        if (previous.payload_hash !== digest) throw new Error("O lote já foi gravado com outro conteúdo.");
        await connection.query("COMMIT");
        return previous.result as BatchResult;
      }
      const normalized = input.rows.map(row => ({ ...row, ...normalizeRecord(row) }));
      const codes = normalized.map(row => normalizeHeader(row.values.code)).filter(Boolean);
      const names = normalized.map(row => normalizeHeader(row.values.name)).filter(Boolean);
      const documents = normalized.map(row => text(row.values.cnpj)).filter(Boolean);
      const candidates = (await connection.query<Contact>(`SELECT * FROM contacts WHERE organization_id=$1 AND
        (crm_import_key(external_code)=ANY($2::text[]) OR crm_import_key(display_name)=ANY($3::text[]) OR crm_import_key(legal_name)=ANY($3::text[])
         OR regexp_replace(coalesce(cnpj,''),'[^0-9]','','g')=ANY($4::text[])) FOR UPDATE`, [organizationId, codes, names, documents])).rows;
      const result: BatchResult = { counts: emptyCounts(), issues: [] };
      for (const row of normalized) {
        result.counts.processed++;
        await connection.query("SAVEPOINT import_row");
        const before = { ...result.counts };
        try {
          const values = row.values;
          if ((config.mode === "base" && (!values.code || !values.name)) || (config.mode === "form" && !values.code)) throw new RowIssue("Código e/ou nome obrigatório ausente.");
          if (text(values.code).length > 80 || (values.state && text(values.state).length !== 2)) throw new RowIssue("Código muito longo ou UF inválida.");
          if (values.cnpj && !/^\d{14}$/.test(text(values.cnpj))) throw new RowIssue("CNPJ deve conter 14 dígitos.");
          const { contact, matched } = resolveImportContact(values, candidates, config.mode);
          if (contact) result.counts[matched]++;
          if (contact && protectedCustomer(contact)) {
            result.counts.protected++;
            result.issues.push({ row: row.rowNumber, kind: "protected", message: "Cliente ativo fora da base preservado." });
          } else {
            if (!contact && config.mode !== "base") throw new RowIssue("Cliente sem correspondência segura.", "unmatched");
            if (contact && config.mode === "base" && values.code && contact.external_code && normalizeHeader(values.code) !== normalizeHeader(contact.external_code)) throw new RowIssue("O CNPJ pertence a outro código de cliente.", "conflict");
            if (contact && values.cnpj && contact.cnpj && text(contact.cnpj).replace(/\D/g, "") !== values.cnpj) throw new RowIssue("O código pertence a outro CNPJ.", "conflict");
            const key = config.mode === "billing" ? `billing:${values.order}:${productionLineKey(values)}`
              : config.mode === "base" ? `base:${normalizeHeader(values.code)}` : `${config.mode}:${contact?.id ?? normalizeHeader(values.code)}`;
            if (config.mode !== "form") {
              const prior = (await connection.query("SELECT payload_hash FROM spreadsheet_row_targets WHERE run_id=$1 AND target_key=$2", [input.runId, key])).rows[0];
              if (prior && prior.payload_hash !== hash(values)) throw new RowIssue("Linhas divergentes para o mesmo cliente/item nesta importação.", "conflict");
              await connection.query("INSERT INTO spreadsheet_row_targets(run_id,target_key,payload_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [input.runId, key, hash(values)]);
            }
            const updated = await processRow(connection, config, values, contact, organizationId, result);
            if (updated) {
              const index = candidates.findIndex(c => c.id === updated.id);
              if (index >= 0) candidates[index] = updated; else candidates.push(updated);
            }
          }
          for (const warning of row.warnings) result.issues.push({ row: row.rowNumber, kind: "warning", message: warning });
          await connection.query("RELEASE SAVEPOINT import_row");
        } catch (error) {
          await connection.query("ROLLBACK TO SAVEPOINT import_row");
          await connection.query("RELEASE SAVEPOINT import_row");
          result.counts = before;
          if (!(error instanceof RowIssue) && !/^(22|23)/.test(String((error as { code?: string }).code))) throw error;
          const kind = error instanceof RowIssue ? error.kind : "error";
          result.counts[kind === "conflict" ? "conflicts" : kind === "unmatched" ? "unmatched" : "rejected"]++;
          result.issues.push({ row: row.rowNumber, kind, message: error instanceof RowIssue ? error.message : "Valor incompatível com o cadastro. Confira os campos e seus limites." });
        }
      }
      await connection.query("INSERT INTO spreadsheet_chunks(run_id,chunk_index,payload_hash,result) VALUES($1,$2,$3,$4)", [input.runId, input.index, digest, JSON.stringify(result)]);
      await connection.query("DELETE FROM spreadsheet_failures WHERE run_id=$1 AND chunk_index=$2", [input.runId, input.index]);
      await connection.query(`UPDATE spreadsheet_runs SET status=CASE WHEN (SELECT count(*) FROM spreadsheet_chunks WHERE run_id=$1)=total_chunks THEN 'completed' ELSE 'processing' END,
        completed_at=CASE WHEN (SELECT count(*) FROM spreadsheet_chunks WHERE run_id=$1)=total_chunks THEN now() ELSE NULL END WHERE id=$1`, [input.runId]);
      await connection.query("COMMIT");
      if (config.mode === "base" && input.index === run.total_chunks - 1) {
        void geocodeContacts(pool, organizationId)
          .then(async summary => {
            console.log("[Contact geocoding after import]", summary);
            console.log("[Commercial territories after import]", await syncCommercialTerritories());
          })
          .catch(error => console.error("[Contact geocoding after import]", error.message));
      }
      return result;
    } catch (error) {
      await connection.query("ROLLBACK");
      try { await connection.query(`INSERT INTO spreadsheet_failures(run_id,chunk_index,message)
        SELECT id,$3,'Lote não concluído. Reenvie os registros pendentes.' FROM spreadsheet_runs WHERE id=$1 AND organization_id=$2
        ON CONFLICT(run_id,chunk_index) DO UPDATE SET failed_at=now(),message=EXCLUDED.message`, [input.runId, organizationId, input.index]); } catch { /* Preserve original connection error. */ }
      throw error;
    }
    finally { connection.release(); }
  };
  return { start, chunk, report, history };
}

async function processRow(db: PoolClient, config: RunConfig, v: ImportRecord["values"], contact: Contact | undefined, org: string, result: BatchResult): Promise<Contact | undefined> {
  if (config.mode === "billing") {
    if (!v.order || text(v.order).length > 80) throw new RowIssue("Número do pedido ausente ou inválido.");
    if (v.amount === undefined && v.weight === undefined && !v.lastPurchase) throw new RowIssue("Nenhum valor, peso ou data de faturamento válido.");
    const order = (await db.query("SELECT * FROM production_orders WHERE organization_id=$1 AND order_number=$2 FOR UPDATE", [org, v.order])).rows[0];
    const commercialOwners = (await db.query(`SELECT o.contact_id FROM crm_orders p LEFT JOIN crm_quotes q ON q.id=p.quote_id JOIN crm_opportunities o ON o.id=coalesce(p.opportunity_id,q.opportunity_id)
      JOIN contacts owner ON owner.id=o.contact_id WHERE owner.organization_id=$1 AND p.external_number=$2`, [org, v.order])).rows;
    if (commercialOwners.some(o => o.contact_id !== contact!.id) || (order && (order.contact_id ? order.contact_id !== contact!.id
      : ![contact!.display_name, contact!.legal_name].some(name => normalizeHeader(name) === normalizeHeader(order.customer_name))
        || (!order.city && !order.state) || (order.city && normalizeHeader(order.city) !== normalizeHeader(contact!.city)) || (order.state && normalizeHeader(order.state) !== normalizeHeader(contact!.state))))) throw new RowIssue("Pedido associado a outro cliente ou sem vínculo seguro; proprietário preservado.", "conflict");
    const lineKey = productionLineKey(v);
    const oldLine = (await db.query("SELECT record_data FROM production_import_lines WHERE organization_id=$1 AND order_number=$2 AND line_key=$3", [org, v.order, lineKey])).rows[0];
    const line = { ...oldLine?.record_data, ...v };
    const changed = stable(oldLine?.record_data) !== stable(line);
    await db.query(`INSERT INTO production_orders(organization_id,order_number,contact_id,customer_name,city,state,order_date,channel,seller_name,raw_data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(organization_id,order_number) DO UPDATE SET contact_id=EXCLUDED.contact_id,
      order_date=coalesce(EXCLUDED.order_date,production_orders.order_date)`, [org, v.order, contact!.id, contact!.display_name, contact!.city, contact!.state, v.orderDate ?? null, v.channel ?? null, v.seller ?? null, JSON.stringify(v)]);
    if (changed) await db.query(`INSERT INTO production_import_lines(organization_id,order_number,line_key,contact_id,record_data,run_id) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(organization_id,order_number,line_key) DO UPDATE SET record_data=EXCLUDED.record_data,run_id=EXCLUDED.run_id,updated_at=now()`, [org, v.order, lineKey, contact!.id, JSON.stringify(line), config.id]);
    const aggregate = (await db.query(`SELECT sum((record_data->>'amount')::numeric) AS revenue,sum((record_data->>'weight')::numeric) AS weight,
      count(DISTINCT order_number)::int AS purchases,max(record_data->>'lastPurchase') AS last_purchase
      FROM production_import_lines WHERE contact_id=$1`, [contact!.id])).rows[0];
    const metrics = { ...(contact!.raw_data?.import_metrics ?? {}), historicalAmount: Number(aggregate.revenue ?? 0), weight: Number(aggregate.weight ?? 0), purchases: aggregate.purchases,
      averageTicket: aggregate.purchases ? Number(aggregate.revenue ?? 0) / aggregate.purchases : null };
    result.counts.ordersValidated++;
    const purchase = purchaseFields(contact!, aggregate.last_purchase);
    const effectiveDate = purchase.last_purchase_at ?? contact!.last_purchase_at;
    const recency: Record<string, unknown> = {};
    if (effectiveDate) {
      const days = Math.max(0, Math.floor((Date.now() - Date.parse(dateOnly(effectiveDate))) / 86400000));
      Object.assign(metrics, { inactiveDays: days, recencyScore: days >= 90 ? 30 : days >= 60 ? 20 : 0,
        priorityScore: (days >= 90 ? 30 : days >= 60 ? 20 : 0) + (metrics.marginBoost ?? 0) });
      Object.assign(recency, { status: days >= 60 ? "inactive" : "active", inactive_since: days >= 60 ? dateOnly(effectiveDate) : null,
        last_purchase_band: days >= 90 ? "90 dias ou mais" : days >= 60 ? "60 a 89 dias" : "Compra recente" });
    }
    const updated = await updateContact(db, contact!, { raw_data: { ...contact!.raw_data, import_metrics: metrics }, ...purchase, ...recency });
    result.counts[changed || updated.changed ? "updated" : "unchanged"]++;
    return updated.contact;
  }
  if (config.mode === "form") {
    const response = { ...v };
    for (const key of ["startedAt", "completedAt"] as const) {
      if (response[key]) {
        const raw = text(response[key]);
        const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
        const iso = br ? `${br[3]}-${br[2]}-${br[1]}T${br[4] ?? "00"}:${br[5] ?? "00"}:${br[6] ?? "00"}-03:00` : raw;
        if (!dateValue(iso.slice(0, 10))) throw new RowIssue("Data de atendimento inválida.");
        const date = new Date(iso);
        if (!Number.isFinite(date.getTime()) || date > new Date() || date.getUTCFullYear() < 1900) throw new RowIssue("Data de atendimento inválida.");
        response[key] = date.toISOString();
      }
    }
    if (response.startedAt && response.completedAt && text(response.completedAt) < text(response.startedAt)) throw new RowIssue("Conclusão anterior ao início do atendimento.");
    const inserted = await db.query(`INSERT INTO imported_form_responses(organization_id,contact_id,fingerprint,record_data,run_id) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(organization_id,fingerprint) DO NOTHING RETURNING id`, [org, contact!.id, hash({ contact: contact!.id, response }), JSON.stringify(response), config.id]);
    if (!inserted.rows.length) { result.counts.unchanged++; return contact; }
    result.counts.responses++;
    result.counts.updated++;
    if (["reativado", "clientereativado"].includes(normalizeHeader(response.outcome))) {
      const updated = await updateContact(db, contact!, { status: "active", reactivation_status: "reactivated", inactive_since: null });
      if (updated.changed) result.counts.reactivated++;
      return updated.contact;
    }
    return contact;
  }
  if (config.mode === "margin") {
    if (v.marginPercent === undefined && v.marginAmount === undefined) throw new RowIssue("Nenhuma margem válida.");
    const metrics = { ...contact!.raw_data?.import_metrics };
    for (const key of ["marginPercent", "marginAmount"] as const) if (v[key] !== undefined) metrics[key] = v[key];
    if (config.marginThreshold !== null && typeof metrics.marginPercent === "number") metrics.marginBoost = metrics.marginPercent > config.marginThreshold ? config.marginBoost : 0;
    metrics.priorityScore = (metrics.recencyScore ?? 0) + (metrics.marginBoost ?? 0);
    const updated = await updateContact(db, contact!, { raw_data: { ...contact!.raw_data, import_metrics: metrics } });
    result.counts[updated.changed ? "updated" : "unchanged"]++;
    return updated.contact;
  }
  const fields: Record<string, unknown> = {};
  const columns: Partial<Record<ImportField, string>> = { code: "external_code", name: "display_name", cnpj: "cnpj", postalCode: "postal_code", address: "address", phone: "phone", email: "email", city: "city", state: "state", region: "region_name", seller: "owner_name", creditLimit: "credit_limit" };
  for (const [key, column] of Object.entries(columns)) if (v[key as ImportField] !== undefined) fields[column] = v[key as ImportField];
  if (v.whatsapp && !v.phone) fields.phone = v.whatsapp;
  const metrics = { ...contact?.raw_data?.import_metrics };
  for (const key of ["segment", "amount", "weight", "historicalAmount", "purchases", "inactiveDays", "inactiveBand", "channel", "sellerType", "whatsapp"] as const) if (v[key] !== undefined) metrics[key] = v[key];
  const date = v.lastPurchase || (typeof v.inactiveDays === "number" && v.inactiveDays >= 0 && v.inactiveDays <= 45000 ? new Date(Date.now() - v.inactiveDays * 86400000).toISOString().slice(0, 10) : undefined);
  const purchase = purchaseFields(contact, date);
  const effectiveDate = purchase.last_purchase_at ?? contact?.last_purchase_at;
  if (effectiveDate) {
    const days = Math.max(0, Math.floor((Date.now() - Date.parse(dateOnly(effectiveDate))) / 86400000));
    metrics.inactiveDays = days;
    metrics.recencyScore = days >= 90 ? 30 : days >= 60 ? 20 : 0;
    fields.last_purchase_band = days >= 90 ? "90 dias ou mais" : days >= 60 ? "60 a 89 dias" : "Compra recente";
    fields.status = days >= 60 ? "inactive" : "active";
    fields.inactive_since = days >= 60 ? dateOnly(effectiveDate) : null;
  } else if (v.inactiveBand) fields.last_purchase_band = v.inactiveBand;
  if (typeof metrics.historicalAmount === "number" && metrics.purchases > 0) metrics.averageTicket = metrics.historicalAmount / metrics.purchases;
  metrics.priorityScore = (metrics.recencyScore ?? 0) + (metrics.marginBoost ?? 0);
  Object.assign(fields, purchase, { raw_data: { ...contact?.raw_data, import_metrics: metrics } });
  if (contact) {
    const updated = await updateContact(db, contact, fields);
    result.counts[updated.changed ? "updated" : "unchanged"]++;
    return updated.contact;
  }
  const keys = Object.keys(fields);
  const inserted = await db.query<Contact>(`INSERT INTO contacts(organization_id,source_kind,${keys.join(",")}) VALUES($1,'spreadsheet',${keys.map((_, i) => `$${i + 2}`).join(",")}) RETURNING *`, [org, ...keys.map(key => fields[key])]);
  result.counts.created++;
  return inserted.rows[0];
}

function purchaseFields(contact: Contact | undefined, date: unknown): Record<string, unknown> {
  if (!date) return {};
  const old = dateOnly(contact?.last_purchase_at);
  return !old || dateOnly(date) > old ? { last_purchase_at: dateOnly(date) } : {};
}
async function updateContact(db: PoolClient, contact: Contact, fields: Record<string, unknown>) {
  const changes = Object.entries(fields).filter(([key, value]) => {
    const old = contact[key];
    if (key === "last_purchase_at" || key === "inactive_since") return dateOnly(old) !== dateOnly(value);
    if (key === "credit_limit") return Number(old) !== Number(value);
    return stable(old ?? null) !== stable(value ?? null);
  });
  if (!changes.length) return { changed: false, contact };
  const updated = await db.query<Contact>(`UPDATE contacts SET ${changes.map(([key], index) => `${key}=$${index + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`, [contact.id, ...changes.map(([, value]) => value)]);
  return { changed: true, contact: updated.rows[0] };
}
export async function spreadsheetImporter() {
  const pool = await getPool();
  if (!pool) throw new Error("Banco indisponível.");
  const org = await getDefaultOrganization();
  return createSpreadsheetImporter(pool, org.id);
}
