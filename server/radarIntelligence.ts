import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { getDefaultOrganization, getPool } from "./db";
import { cityKey, loadMunicipalities, syncCommercialTerritories, type Municipality } from "./territorySync";
import { geocodeContactAddresses, geocodeContactAddressesWithGeoapify } from "./contactGeocoding";
import * as XLSX from "xlsx";

export const radarIntelligence = Router();
const handle = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
const normalizedPlace = (city: unknown, state: unknown) => `${cityKey(city)}|${String(state ?? "").toUpperCase()}`;
let municipalityCache: Municipality[] | null = null;
const municipalities = () => municipalityCache ??= loadMunicipalities();
const municipalityMap = () => new Map(municipalities().map(item => [normalizedPlace(item.city, item.state), item]));
const REFERENCE_SHEET_ID = process.env.RADAR_REFERENCE_SHEET_ID || "1WO58NjIIxslftuDX1_CwJP1H4xc7CfrYxJHN-Nb1Epw";

async function syncReferenceCustomerCnaes() {
  const response = await fetch(`https://docs.google.com/spreadsheets/d/${REFERENCE_SHEET_ID}/export?format=xlsx`, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`Não foi possível baixar a planilha de referência (${response.status}).`);
  const workbook = XLSX.read(Buffer.from(await response.arrayBuffer()), { type: "buffer", raw: false });
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets["Clientes Enriquecidos"], { defval: "" });
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const org = await getDefaultOrganization();
  let matched = 0;
  for (const row of rows) {
    const cnpj = digits(row.CNPJ);
    const primary = digits(row["CNAE Principal"]);
    if (cnpj.length !== 14 || primary.length !== 7) continue;
    const segment = String(row.Segmento || "").trim() || null;
    const secondary = String(row["CNAEs Secundários"] || "").trim() || null;
    const description = String(row["Descrição CNAE Principal"] || "").trim() || null;
    const result = await pool.query(
      `UPDATE contacts SET primary_cnae=$3,cnae_description=$4,
         raw_data=jsonb_set(jsonb_set(coalesce(raw_data,'{}'::jsonb),'{referenceSpreadsheet}',to_jsonb($5::text),true),'{import_metrics}',
           coalesce(raw_data->'import_metrics','{}'::jsonb)||jsonb_build_object('segment',$6::text,'secondaryCnaes',$7::text)),updated_at=now()
       WHERE organization_id=$1 AND regexp_replace(coalesce(cnpj,''),'[^0-9]','','g')=$2 RETURNING id`,
      [org.id, cnpj, primary, description, REFERENCE_SHEET_ID, segment, secondary]
    );
    matched += result.rowCount ?? 0;
  }
  return { source: REFERENCE_SHEET_ID, rows: rows.length, matched };
}

async function publicJson(url: string) {
  const response = await fetch(url, { headers: { "user-agent": "CRM-Aster/1.0 contato@grupoabr.com.br" }, signal: AbortSignal.timeout(20_000) });
  const body = await response.text();
  let data: any; try { data = JSON.parse(body); } catch { data = null; }
  if (!response.ok || !data) throw new Error(data?.message || `Consulta externa indisponível (${response.status}).`);
  return data;
}

async function fetchCnpjProfile(cnpj: string) {
  try {
    const data = await publicJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    return {
      source: "BrasilAPI", companyName: data.razao_social, tradeName: data.nome_fantasia,
      activity: data.cnae_fiscal_descricao, primaryCnae: String(data.cnae_fiscal || "").padStart(7, "0"),
      postalCode: data.cep, city: data.municipio, state: data.uf,
      address: [data.descricao_tipo_de_logradouro, data.logradouro, data.numero, data.bairro].filter(Boolean).join(" "),
    };
  } catch (primaryError) {
    const data = await publicJson(`https://api.opencnpj.com.br/cnpj/${cnpj}`);
    const office = data.estabelecimento ?? {};
    const activity = office.atividade_principal ?? {};
    if (!office.cnpj) throw primaryError;
    return {
      source: "OpenCNPJ", companyName: data.razao_social, tradeName: office.nome_fantasia,
      activity: activity.descricao, primaryCnae: String(activity.id || "").padStart(7, "0"),
      postalCode: office.cep, city: office.cidade?.nome, state: office.estado?.sigla ?? office.uf,
      address: [office.tipo_logradouro, office.logradouro, office.numero, office.bairro].filter(Boolean).join(" "),
    };
  }
}

const normalizeText = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const divisionScores: Record<string, [number, string]> = {
  "24": [22, "metalurgia e transformação de metais"], "25": [38, "fabricação de produtos de metal"],
  "27": [15, "equipamentos elétricos"], "28": [30, "máquinas e equipamentos"], "29": [20, "veículos e componentes"],
  "30": [20, "equipamentos de transporte"], "31": [12, "fabricação de móveis"], "33": [27, "manutenção industrial"],
  "41": [28, "construção de edifícios"], "42": [25, "obras de infraestrutura"], "43": [25, "serviços de construção"],
};
const positiveRules: Array<[RegExp, number, string]> = [
  [/ESTRUTURAS? METAL|ESQUADRIAS? DE METAL|SERRALHER/, 38, "atividade com estruturas, esquadrias ou serralheria"],
  [/CALDEIRARIA/, 34, "atividade de caldeiraria"], [/ARTEFATOS?.*(FERRO|ACO|METAL)/, 32, "artefatos metálicos"],
  [/(TUBOS?|PERFIS?|CHAPAS?|TELHAS?).*(ACO|METAL)/, 32, "produtos de aço ou metal"],
  [/(TELHADOS?|COBERTURAS?|CALHAS)/, 28, "coberturas, telhados ou calhas"],
  [/COMERCIO ATACADISTA.*(METAIS|FERRAGENS|MATERIAL DE CONSTRUCAO)/, 30, "revenda atacadista aderente"],
  [/COMERCIO VAREJISTA.*(FERRAGENS|MATERIAL DE CONSTRUCAO)/, 22, "revenda varejista aderente"],
  [/(CONSTRUCAO DE EDIFICIOS|OBRAS? DE )/, 22, "atividade de construção"],
  [/(MAQUINAS?|EQUIPAMENTOS?)/, 17, "máquinas ou equipamentos"], [/FABRICACAO/, 8, "atividade fabril"],
];
const negativeRules: Array<[RegExp, number, string]> = [
  [/(HOLDING|PARTICIPACOES SOCIETARIAS)/, 45, "atividade societária"],
  [/(CONTABIL|JURIDIC|CONSULTORIA EM GESTAO)/, 40, "serviço administrativo ou profissional"],
  [/(RESTAURANTE|ALIMENTACAO|PADARIA|LANCHONETE)/, 45, "atividade de alimentação"],
  [/(ENSINO|ESCOLA|EDUCACAO|MEDIC|ODONTO|HOSPITAL|SAUDE)/, 40, "atividade fora do perfil industrial"],
  [/(ASSOCIACOES?|ORGANIZACOES ASSOCIATIVAS)/, 45, "atividade associativa"],
  [/(IMOBILIARIAS?|ALUGUEL DE IMOVEIS)/, 35, "atividade imobiliária"],
];

export function assessCnae(cnae: string, description: string | null, customerCount: number, totalCustomers: number, topCustomerCount: number) {
  const text = normalizeText(description);
  let fitScore = Math.min(40, 10 + Math.round(30 * customerCount / Math.max(1, topCustomerCount)));
  const rationale = [`Observado em ${customerCount} cliente(s) da carteira (${(customerCount / Math.max(1, totalCustomers) * 100).toFixed(2)}%)`];
  const division = divisionScores[cnae.slice(0, 2)];
  if (division) { fitScore += division[0]; rationale.push(division[1]); }
  for (const [pattern, points, reason] of positiveRules) if (pattern.test(text)) { fitScore += points; rationale.push(reason); }
  let negative = 0;
  for (const [pattern, points, reason] of negativeRules) if (pattern.test(text) && points > negative) { negative = points; rationale.push(reason); }
  fitScore = Math.max(0, Math.min(100, fitScore - negative));
  const reviewStatus = customerCount < 3 ? "pending" : fitScore >= 60 ? "approved" : fitScore <= 25 || negative >= 40 ? "rejected" : "pending";
  if (reviewStatus === "pending") rationale.push("Requer curadoria manual");
  return { fitScore, reviewStatus, rationale: [...new Set(rationale)] };
}

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude), dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function distanceToRoute(point: { latitude: number; longitude: number }, origin: { latitude: number; longitude: number }, destination: { latitude: number; longitude: number }) {
  const latitudeScale = 111.195;
  const longitudeScale = latitudeScale * Math.cos(((origin.latitude + destination.latitude) / 2) * Math.PI / 180);
  const endX = (destination.longitude - origin.longitude) * longitudeScale, endY = (destination.latitude - origin.latitude) * latitudeScale;
  const pointX = (point.longitude - origin.longitude) * longitudeScale, pointY = (point.latitude - origin.latitude) * latitudeScale;
  const lengthSquared = endX ** 2 + endY ** 2;
  const progress = lengthSquared ? Math.max(0, Math.min(1, (pointX * endX + pointY * endY) / lengthSquared)) : 0;
  const nearest = { latitude: origin.latitude + (destination.latitude - origin.latitude) * progress, longitude: origin.longitude + (destination.longitude - origin.longitude) * progress };
  return { distanceKm: distanceKm(point, nearest), alongRouteKm: progress * distanceKm(origin, destination) };
}

function resolveEndpoint(input: any, label: string) {
  if (Number.isFinite(Number(input?.latitude)) && Number.isFinite(Number(input?.longitude))) return { ...input, latitude: Number(input.latitude), longitude: Number(input.longitude) };
  const found = municipalityMap().get(normalizedPlace(input?.city, input?.state));
  if (!found) throw new Error(`${label}: município/UF não encontrado.`);
  return { name: input?.name || found.city, city: found.city, state: found.state, latitude: found.latitude, longitude: found.longitude };
}

radarIntelligence.get("/lookup/cep/:cep", handle(async (req, res) => {
  const cep = digits(req.params.cep);
  if (cep.length !== 8) { res.status(400).json({ error: "CEP inválido." }); return; }
  const data = await publicJson(`https://brasilapi.com.br/api/cep/v2/${cep}`);
  res.json({ source: "BrasilAPI", postalCode: data.cep, state: data.state, city: data.city, street: data.street, neighborhood: data.neighborhood, address: [data.street, data.neighborhood].filter(Boolean).join(", "), latitude: Number(data.location?.coordinates?.latitude) || null, longitude: Number(data.location?.coordinates?.longitude) || null });
}));

radarIntelligence.get("/lookup/cnpj/:cnpj", handle(async (req, res) => {
  const cnpj = digits(req.params.cnpj);
  if (cnpj.length !== 14) { res.status(400).json({ error: "CNPJ inválido." }); return; }
  res.json({ cnpj, ...await fetchCnpjProfile(cnpj) });
}));

radarIntelligence.get("/routes/filter-options", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const [segments, products, statuses] = await Promise.all([
    pool.query(`SELECT segment,count(*)::int AS amount FROM (
      SELECT nullif(trim(raw_data->'import_metrics'->>'segment'),'') AS segment
      FROM contacts WHERE organization_id=$1
    ) data WHERE segment IS NOT NULL GROUP BY segment ORDER BY amount DESC,segment LIMIT 100`, [org.id]),
    pool.query(`SELECT product,count(*)::int AS amount FROM (
      SELECT nullif(trim(coalesce(record_data->>'item',record_data->>'product',record_data->>'description')),'') AS product
      FROM production_import_lines WHERE organization_id=$1
    ) data WHERE product IS NOT NULL GROUP BY product ORDER BY amount DESC,product LIMIT 150`, [org.id]),
    pool.query(`SELECT CASE WHEN status='prospect' THEN 'prospect' WHEN status='inactive' OR inactive_since IS NOT NULL THEN 'inactive' ELSE 'active' END AS status,count(*)::int AS amount
      FROM contacts WHERE organization_id=$1 GROUP BY 1 ORDER BY 1`, [org.id]),
  ]);
  res.json({ segments: segments.rows, products: products.rows, statuses: statuses.rows });
}));

radarIntelligence.post("/routes/suggestions", handle(async (req, res) => {
  const parsed = z.object({
    origin: z.any(), destination: z.any(),
    corridorKm: z.number().min(1).max(100).default(15),
    maxStops: z.number().int().min(1).max(50).default(20),
    statuses: z.array(z.enum(["active", "inactive", "prospect"])).min(1).default(["active", "inactive", "prospect"]),
    segment: z.string().trim().max(160).optional().default(""),
    product: z.string().trim().max(160).optional().default(""),
    cnae: z.string().trim().max(20).optional().default(""),
    minRevenue: z.number().min(0).nullable().optional(),
    maxRevenue: z.number().min(0).nullable().optional(),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Confira origem, destino e limites da rota." }); return; }
  const origin = resolveEndpoint(parsed.data.origin, "Saída"), destination = resolveEndpoint(parsed.data.destination, "Destino");
  const org = await getDefaultOrganization(), pool = await getPool();
  const latitudePadding = parsed.data.corridorKm / 111.195;
  const longitudePadding = parsed.data.corridorKm / (111.195 * Math.max(0.2, Math.cos(((origin.latitude + destination.latitude) / 2) * Math.PI / 180)));
  const { rows } = await pool.query(
    `WITH purchase_history AS (
       SELECT contact_id,
              coalesce(sum(CASE WHEN record_data->>'amount' ~ '^-?[0-9]+([.,][0-9]+)?$' THEN replace(record_data->>'amount',',','.')::numeric ELSE 0 END),0) AS revenue,
              array_remove(array_agg(DISTINCT nullif(trim(coalesce(record_data->>'item',record_data->>'product',record_data->>'description')),'')),NULL) AS products
       FROM production_import_lines WHERE organization_id=$1 GROUP BY contact_id
     )
     SELECT contacts.id,display_name,trade_name,cnpj,address,postal_code,city,state,latitude::float8,longitude::float8,status,
       CASE WHEN status='inactive' OR inactive_since IS NOT NULL THEN 'inactive' WHEN status='prospect' THEN 'prospect' ELSE 'active' END AS portfolio_status,
       raw_data->'import_metrics'->>'segment' AS segment,primary_cnae,cnae_description,
       coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS location_accuracy,
       coalesce(history.revenue,0)::float8 AS historical_revenue,coalesce(history.products,'{}'::text[]) AS products
     FROM contacts
     LEFT JOIN purchase_history history ON history.contact_id=contacts.id
     WHERE contacts.organization_id=$1 AND latitude IS NOT NULL AND longitude IS NOT NULL
       AND latitude BETWEEN $8 AND $9 AND longitude BETWEEN $10 AND $11
       AND (CASE WHEN status='prospect' THEN 'prospect' WHEN status='inactive' OR inactive_since IS NOT NULL THEN 'inactive' ELSE 'active' END)=ANY($2::text[])
       AND ($3='' OR lower(coalesce(raw_data->'import_metrics'->>'segment',''))=lower($3))
       AND ($4='' OR EXISTS(SELECT 1 FROM unnest(coalesce(history.products,'{}'::text[])) product WHERE lower(product) LIKE '%'||lower($4)||'%'))
       AND ($5='' OR regexp_replace(coalesce(primary_cnae,''),'[^0-9]','','g') LIKE regexp_replace($5,'[^0-9]','','g')||'%')
       AND ($6::numeric IS NULL OR coalesce(history.revenue,0)>=$6)
       AND ($7::numeric IS NULL OR coalesce(history.revenue,0)<$7)`,
    [org.id, parsed.data.statuses, parsed.data.segment, parsed.data.product, parsed.data.cnae, parsed.data.minRevenue ?? null, parsed.data.maxRevenue ?? null,
      Math.min(origin.latitude, destination.latitude) - latitudePadding, Math.max(origin.latitude, destination.latitude) + latitudePadding,
      Math.min(origin.longitude, destination.longitude) - longitudePadding, Math.max(origin.longitude, destination.longitude) + longitudePadding]);
  type SuggestedRow = Record<string, any> & { latitude: number; longitude: number; status: string };
  type PositionedRow = { row: SuggestedRow; position: { distanceKm: number; alongRouteKm: number } };
  const suggestions = (rows as SuggestedRow[]).map((row): PositionedRow => ({ row, position: distanceToRoute(row, origin, destination) }))
    .filter((item: PositionedRow) => item.position.distanceKm <= parsed.data.corridorKm)
    .sort((a: PositionedRow, b: PositionedRow) => (a.row.status === "prospect" ? -1 : 1) - (b.row.status === "prospect" ? -1 : 1) || a.position.alongRouteKm - b.position.alongRouteKm)
    .slice(0, parsed.data.maxStops).map(({ row, position }: PositionedRow) => ({
      id: row.status === "prospect" ? row.id : `customer-${row.id}`, entityId: row.id,
      customerId: row.status === "prospect" ? null : row.id, prospectId: row.status === "prospect" ? row.id : null,
      kind: row.status === "prospect" ? "prospect" : "customer", name: row.trade_name || row.display_name, companyName: row.display_name,
      cnpj: row.cnpj, address: row.address, postalCode: row.postal_code, city: row.city, state: row.state,
      latitude: row.latitude, longitude: row.longitude, portfolioStatus: row.portfolio_status, segment: row.segment,
      macroSegment: row.segment, primaryCnae: row.primary_cnae, cnaeDescription: row.cnae_description,
      historicalRevenue: Number(row.historical_revenue || 0), products: row.products,
      locationAccuracy: row.location_accuracy, distanceFromRouteKm: Number(position.distanceKm.toFixed(1)), alongRouteKm: Number(position.alongRouteKm.toFixed(1)),
    }));
  res.json({ origin, destination, corridorKm: parsed.data.corridorKm, maxStops: parsed.data.maxStops, filters: parsed.data, suggestions });
}));

async function refreshCnaeCurations(pool: any, orgId: string) {
  const { rows } = await pool.query(
    `SELECT primary_cnae AS cnae,max(cnae_description) AS description,count(*)::int AS customer_count
     FROM contacts WHERE organization_id=$1 AND primary_cnae IS NOT NULL AND status<>'prospect' GROUP BY primary_cnae ORDER BY count(*) DESC`, [orgId]);
  const total = rows.reduce((sum: number, row: any) => sum + Number(row.customer_count), 0);
  const top = Number(rows[0]?.customer_count ?? 1);
  for (const row of rows) {
    const assessment = assessCnae(row.cnae, row.description, Number(row.customer_count), total, top);
    await pool.query(
      `INSERT INTO radar_cnae_curations(cnae,description,source_customer_count,customer_share,fit_score,rationale,review_status)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT(cnae) DO UPDATE SET description=coalesce(EXCLUDED.description,radar_cnae_curations.description),
         source_customer_count=EXCLUDED.source_customer_count,customer_share=EXCLUDED.customer_share,fit_score=EXCLUDED.fit_score,
         rationale=EXCLUDED.rationale,review_status=CASE WHEN radar_cnae_curations.reviewed_by IS NULL THEN EXCLUDED.review_status ELSE radar_cnae_curations.review_status END,updated_at=now()`,
      [row.cnae, row.description, row.customer_count, Number(row.customer_count) / Math.max(1, total), assessment.fitScore, JSON.stringify(assessment.rationale), assessment.reviewStatus],
    );
  }
}

radarIntelligence.get("/cnaes", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool(); await refreshCnaeCurations(pool, org.id);
  res.json((await pool.query("SELECT * FROM radar_cnae_curations ORDER BY fit_score DESC,source_customer_count DESC,cnae")).rows);
}));

radarIntelligence.patch("/cnaes/:cnae", handle(async (req, res) => {
  const cnae = digits(req.params.cnae), review = z.enum(["approved", "rejected", "pending"]).safeParse(req.body?.reviewStatus);
  if (cnae.length !== 7 || !review.success) { res.status(400).json({ error: "CNAE ou decisão inválida." }); return; }
  const pool = await getPool();
  const result = await pool.query("UPDATE radar_cnae_curations SET review_status=$2,reviewed_by=$3,updated_at=now() WHERE cnae=$1 RETURNING *", [cnae, review.data, res.locals.user.email]);
  if (!result.rows[0]) { res.status(404).json({ error: "CNAE não encontrado." }); return; } res.json(result.rows[0]);
}));

radarIntelligence.get("/enrichment/cnae/status", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const { rows } = await pool.query(`SELECT count(*) FILTER(WHERE primary_cnae IS NOT NULL)::int AS enriched,count(*) FILTER(WHERE primary_cnae IS NULL AND length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))=14)::int AS pending,count(*) FILTER(WHERE length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))<>14)::int AS missing_cnpj FROM contacts WHERE organization_id=$1 AND status<>'prospect'`, [org.id]);
  res.json({ ...rows[0], failed: 0 });
}));

let cnaeEnrichmentRun: Promise<{ processed: number; failed: number; remaining: number }> | null = null;

export async function enrichPendingCnaes(requestedLimit = 5) {
  if (cnaeEnrichmentRun) return cnaeEnrichmentRun;
  cnaeEnrichmentRun = (async () => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const limit = Math.max(1, Math.min(50, Math.trunc(requestedLimit)));
  const candidates = (await pool.query(`SELECT id,cnpj FROM contacts WHERE organization_id=$1 AND status<>'prospect' AND primary_cnae IS NULL AND length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))=14 ORDER BY coalesce((raw_data->'cnaeEnrichment'->>'lastAttemptAt')::timestamptz,'epoch'::timestamptz),updated_at LIMIT $2`, [org.id, limit])).rows;
  let processed = 0, failed = 0;
  for (const candidate of candidates) try {
    const cnpj = digits(candidate.cnpj), data = await fetchCnpjProfile(cnpj), cnae = data.primaryCnae;
    if (!/^\d{7}$/.test(cnae)) throw new Error("CNAE ausente");
    await pool.query(`UPDATE contacts SET primary_cnae=$2,cnae_description=$3,raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{cnaeEnrichment}',jsonb_build_object('source',$4::text,'updatedAt',now())),updated_at=now() WHERE id=$1`, [candidate.id, cnae, data.activity || null, data.source]); processed++;
  } catch (error) {
    failed++;
    await pool.query(`UPDATE contacts SET raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{cnaeEnrichment}',jsonb_build_object('source','BrasilAPI','lastAttemptAt',now(),'lastError',$2::text)),updated_at=now() WHERE id=$1`, [candidate.id, error instanceof Error ? error.message.slice(0, 300) : "Falha externa"]);
  }
  await refreshCnaeCurations(pool, org.id);
  const remaining = Number((await pool.query(`SELECT count(*) FROM contacts WHERE organization_id=$1 AND status<>'prospect' AND primary_cnae IS NULL AND length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))=14`, [org.id])).rows[0].count);
  return { processed, failed, remaining };
  })().finally(() => { cnaeEnrichmentRun = null; });
  return cnaeEnrichmentRun;
}

radarIntelligence.post("/enrichment/cnae", handle(async (req, res) => {
  const parsed = z.number().int().min(1).max(50).safeParse(req.body?.limit ?? 5);
  if (!parsed.success) { res.status(400).json({ error: "Limite inválido." }); return; }
  res.json(await enrichPendingCnaes(parsed.data));
}));

radarIntelligence.post("/segments/reconcile", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool(), client = await pool.connect();
  try {
    await client.query("BEGIN");
    const macro = (await client.query("INSERT INTO radar_macro_segments(name) VALUES('Carteira CRM') ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id")).rows[0];
    await client.query(`INSERT INTO radar_micro_segments(macro_segment_id,name) SELECT $1,segment FROM (SELECT DISTINCT nullif(trim(raw_data->'import_metrics'->>'segment'),'') segment FROM contacts WHERE organization_id=$2) s WHERE segment IS NOT NULL ON CONFLICT DO NOTHING`, [macro.id, org.id]);
    await client.query(`INSERT INTO radar_cnae_segment_mappings(cnae,micro_segment_id,source_name,review_status)
      SELECT primary_cnae,micro_id,'crm_reconciliation','approved' FROM (
        SELECT c.primary_cnae,m.id micro_id,count(*) amount,row_number() over(partition by c.primary_cnae order by count(*) desc,m.id) rank
        FROM contacts c JOIN radar_micro_segments m ON m.name=c.raw_data->'import_metrics'->>'segment' AND m.macro_segment_id=$1
        WHERE c.organization_id=$2 AND c.primary_cnae IS NOT NULL GROUP BY c.primary_cnae,m.id) ranked WHERE rank=1
      ON CONFLICT(cnae) DO UPDATE SET micro_segment_id=EXCLUDED.micro_segment_id,source_name=EXCLUDED.source_name,updated_at=now()`, [macro.id, org.id]);
    const mapped = Number((await client.query("SELECT count(*) FROM radar_cnae_segment_mappings")).rows[0].count);
    await client.query("COMMIT"); res.json({ mappedCnaes: mapped, referenceCustomers: Number((await pool.query("SELECT count(*) FROM contacts WHERE organization_id=$1 AND primary_cnae IS NOT NULL", [org.id])).rows[0].count) });
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

radarIntelligence.get("/segments", handle(async (_req, res) => {
  const pool = await getPool();
  const taxonomy = (await pool.query(`SELECT micro.id AS micro_segment_id,macro.name AS macro_segment,micro.name AS micro_segment FROM radar_micro_segments micro JOIN radar_macro_segments macro ON macro.id=micro.macro_segment_id ORDER BY macro.name,micro.name`)).rows;
  const mappings = (await pool.query(`SELECT mapping.cnae AS cnae_fiscal,macro.name AS macro_segment,micro.name AS micro_segment,mapping.review_status,mapping.source_name FROM radar_cnae_segment_mappings mapping JOIN radar_micro_segments micro ON micro.id=mapping.micro_segment_id JOIN radar_macro_segments macro ON macro.id=micro.macro_segment_id ORDER BY mapping.cnae`)).rows;
  res.json({ taxonomy, mappings });
}));

radarIntelligence.put("/segments/cnae-mappings/:cnae", handle(async (req, res) => {
  const cnae = digits(req.params.cnae), micro = z.number().int().positive().safeParse(req.body?.microSegmentId);
  if (cnae.length !== 7 || !micro.success) { res.status(400).json({ error: "Mapeamento inválido." }); return; }
  const pool = await getPool();
  const result = await pool.query(`INSERT INTO radar_cnae_segment_mappings(cnae,micro_segment_id,source_name,review_status) SELECT $1,id,'revisao_manual','approved' FROM radar_micro_segments WHERE id=$2 ON CONFLICT(cnae) DO UPDATE SET micro_segment_id=EXCLUDED.micro_segment_id,source_name=EXCLUDED.source_name,review_status='approved',updated_at=now() RETURNING *`, [cnae, micro.data]);
  if (!result.rows[0]) { res.status(404).json({ error: "Segmento não encontrado." }); return; } res.json(result.rows[0]);
}));

radarIntelligence.post("/sync/google-sheet", handle(async (_req, res) => { res.json(await syncCommercialTerritories()); }));
radarIntelligence.post("/sync/reference-customers", handle(async (_req, res) => { res.json(await syncReferenceCustomerCnaes()); }));
radarIntelligence.get("/criteria", handle(async (_req, res) => {
  const pool = await getPool();
  const row = (await pool.query("SELECT setting_value FROM crm_settings WHERE setting_key='radar_criteria' ORDER BY updated_at DESC LIMIT 1")).rows[0];
  res.json(row?.setting_value ?? { inactive: 30, active: 35, prospect: 20, cnae: 15 });
}));
radarIntelligence.put("/criteria", handle(async (req, res) => {
  const parsed = z.object({ inactive: z.number().int().min(0).max(100), active: z.number().int().min(0).max(100), prospect: z.number().int().min(0).max(100), cnae: z.number().int().min(0).max(100) }).safeParse(req.body);
  if (!parsed.success || Object.values(parsed.data).reduce((sum, value) => sum + value, 0) !== 100) { res.status(400).json({ error: "A soma dos pesos deve ser exatamente 100." }); return; }
  const pool = await getPool();
  await pool.query(`INSERT INTO crm_settings(organization_id,setting_key,setting_value) SELECT id,'radar_criteria',$1 FROM organizations ORDER BY created_at LIMIT 1 ON CONFLICT(organization_id,setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`, [JSON.stringify(parsed.data)]);
  res.json(parsed.data);
}));

radarIntelligence.get("/geocoding/status", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const { rows } = await pool.query(
    `SELECT
       count(*) FILTER (WHERE raw_data->'geocoding'->>'accuracy'='rooftop')::int AS rooftop,
       count(*) FILTER (WHERE raw_data->'geocoding'->>'accuracy'='address')::int AS address,
       count(*) FILTER (WHERE coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') IN ('address','rooftop'))::int AS exact,
       count(*) FILTER (WHERE raw_data->'geocoding'->>'accuracy'='street')::int AS street,
       count(*) FILTER (WHERE raw_data->'geocoding'->>'accuracy'='postal_code')::int AS postal_code,
       count(*) FILTER (WHERE coalesce(raw_data->'geocoding'->>'accuracy','municipality_center')='municipality_center')::int AS municipality_center,
       count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL AND length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
         AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('address','rooftop','street'))::int AS address_pending,
       count(*) FILTER (WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
         AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('postal_code','address','rooftop','street'))::int AS pending
     FROM contacts WHERE organization_id=$1`,
    [org.id],
  );
  res.json(rows[0]);
}));

radarIntelligence.post("/geocoding/address-batch", handle(async (_req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  res.json(await geocodeContactAddressesWithGeoapify(pool, org.id));
}));

radarIntelligence.post("/geocoding/addresses", handle(async (req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const requested = z.number().int().min(1).max(50).safeParse(req.body?.limit ?? 20);
  if (!requested.success) { res.status(400).json({ error: "Limite invalido." }); return; }
  res.json(await geocodeContactAddresses(pool, org.id, requested.data));
}));
