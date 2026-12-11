import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { authenticateLocal } from "./_core/localAuth";
import { getDefaultOrganization, getPool } from "./db";
import { radarIntelligence } from "./radarIntelligence";
import { evolutionApi } from "./evolution";
import { saveOutgoingMessage } from "./conversations";
import { getEvolutionInstanceForOwner } from "./evolutionInstances";

const id = z.string().uuid();
const endpoint = z.object({
  name: z.string().max(250).nullish(),
  city: z.string().max(160).nullish(),
  state: z.string().max(2).nullish(),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
}).nullish();
export const routeInput = z.object({
  name: z.string().trim().min(2).max(160),
  routeDate: z.string().date(),
  regionId: id.nullish(),
  origin: endpoint,
  destination: endpoint,
  sellerName: z.string().trim().min(2).max(160).optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("08:00"),
  visitDurationMinutes: z.number().int().min(10).max(240).default(30),
  stops: z.array(z.object({ customerId: id.nullish(), prospectId: id.nullish() })).min(1).max(200),
});
export const visitInput = z.object({
  contactId: id,
  routeStopId: id.nullish(),
  result: z.enum(["Visitado", "Não encontrado", "Interessado", "Sem interesse", "Retornar depois", "Cotação solicitada", "Contato realizado", "Oportunidade aberta", "Decisor ausente", "Sem aderência", "Venda realizada", "Venda perdida"]),
  saleOutcome: z.enum(["sale", "opportunity", "lost"]),
  nextAction: z.string().trim().max(1000).optional(),
  nextActionAt: z.string().datetime().optional(),
  notes: z.string().trim().max(4000).optional(),
  lossReason: z.string().trim().max(2000).optional(),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
  locationAccuracy: z.number().min(0).max(100000).nullish(),
  photo: z.object({ dataBase64: z.string().max(7_500_000), mime: z.enum(["image/jpeg", "image/png", "image/webp"]), name: z.string().max(255) }).nullish(),
}).superRefine((value, ctx) => {
  if (value.saleOutcome === "lost" && (!value.lossReason || value.lossReason.length < 5)) {
    ctx.addIssue({ code: "custom", path: ["lossReason"], message: "Explique por que a visita não gerou venda." });
  }
});

const customerColumns = `id, display_name AS company_name, trade_name, cnpj, city, state,
  address, postal_code, latitude, longitude, external_code AS customer_code, last_purchase_band AS purchase_age_band,
  sales_channel, commercial_region_id,
  coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS location_accuracy,
  primary_cnae, owner_name AS seller_name, status,
  CASE WHEN status = 'inactive' OR inactive_since IS NOT NULL THEN 'inactive'
       WHEN status = 'active' THEN 'active'
       ELSE 'unknown' END AS portfolio_status,
  CURRENT_DATE - last_purchase_at::date AS days_since_last_sale,
  raw_data->'import_metrics'->>'segment' AS segment,
  raw_data->'import_metrics' AS commercial_metrics,
  coalesce((raw_data->'import_metrics'->>'priorityScore')::numeric,0) AS score`;

const mapCustomerColumns = `id, display_name AS company_name, trade_name, cnpj, city, state,
  address, postal_code, latitude, longitude, external_code AS customer_code,
  sales_channel, commercial_region_id,
  coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS location_accuracy,
  owner_name AS seller_name, status,
  CASE WHEN status = 'inactive' OR inactive_since IS NOT NULL THEN 'inactive'
       WHEN status = 'active' THEN 'active'
       ELSE 'unknown' END AS portfolio_status`;

export const radarFrontend = Router();
const handle = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
radarFrontend.use(async (req, res, next) => {
  try {
    const user = await authenticateLocal(req);
    if (!user) { res.status(401).json({ error: "Sessão expirada." }); return; }
    res.locals.user = user;
    next();
  } catch (error) { next(error); }
});

radarFrontend.get(["/customers", "/customers/map", "/route-candidates"], handle(async (req, res) => {
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const map = req.path.endsWith("/map");
  const term = String(req.query.q ?? "").trim().slice(0, 160);
  const limit = Math.min(map ? 25000 : 100, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 50));
  const region = id.safeParse(req.query.regionId);
  const channel = ["retail", "wholesale"].includes(String(req.query.channel)) ? String(req.query.channel) : "";
  const portfolio = ["active", "inactive", "unknown", "prospect"].includes(String(req.query.portfolioStatus)) ? String(req.query.portfolioStatus) : "";
  const city = String(req.query.city ?? "").trim().slice(0, 160);
  const seller = String(req.query.seller ?? "").trim().slice(0, 160);
  const cnae = String(req.query.cnae ?? "").replace(/\D/g, "").slice(0, 7);
  const selectedColumns = map ? mapCustomerColumns : customerColumns;
  const { rows } = await pool.query(
    `SELECT ${selectedColumns} FROM contacts c WHERE organization_id = $1
      AND ($6::boolean OR status <> 'prospect')
      AND (NOT $2::boolean OR (latitude IS NOT NULL AND longitude IS NOT NULL))
      AND ($3 = '' OR concat_ws(' ', display_name, legal_name, trade_name, cnpj, city, external_code) ILIKE '%' || $3 || '%')
      AND ($5::uuid IS NULL OR c.commercial_region_id = $5)
      AND ($7 = '' OR c.sales_channel = $7)
      AND ($8 = '' OR CASE
        WHEN c.status='prospect' THEN 'prospect'
        WHEN c.status='inactive' OR c.inactive_since IS NOT NULL THEN 'inactive'
        WHEN c.status='active' THEN 'active'
        ELSE 'unknown' END = $8)
      AND ($9 = '' OR c.city ILIKE '%' || $9 || '%')
      AND ($10 = '' OR concat_ws(' ',c.owner_name,c.raw_data->'import_metrics'->>'seller') ILIKE '%' || $10 || '%')
      AND ($11 = '' OR c.primary_cnae = $11)
      ORDER BY display_name, id LIMIT $4`,
    [org.id, map, term, limit, region.success ? region.data : null, req.path === "/route-candidates", channel, portfolio, city, seller, cnae],
  );
  if (req.path === "/route-candidates") {
    res.json(rows.map((row: Record<string, unknown>) => ({
      ...row, name: row.trade_name || row.company_name, companyName: row.company_name,
      kind: row.status === "prospect" ? "prospect" : "customer",
      customerId: row.status === "prospect" ? null : row.id,
      prospectId: row.status === "prospect" ? row.id : null,
      portfolioStatus: row.portfolio_status,
    })));
    return;
  }
  res.json(map ? { rows } : rows);
}));

radarFrontend.get("/dashboard", handle(async (_req, res) => {
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const { rows } = await pool.query(
    `SELECT count(*) FILTER (WHERE status <> 'prospect')::int AS customers,
            count(*) FILTER (WHERE status = 'prospect')::int AS prospects,
            count(*) FILTER (WHERE status = 'prospect' AND raw_data->>'priority' = 'high')::int AS high_priority,
            count(*) FILTER (WHERE primary_cnae IS NOT NULL AND status <> 'prospect')::int AS customers_with_cnae,
            count(DISTINCT (city, state)) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL)::int AS mapped_cities,
            (SELECT count(*)::int FROM commercial_regions WHERE organization_id = $1 AND active) AS synced_regions,
            max(updated_at) AS last_sync,
            (SELECT count(*)::int FROM radar_cnae_curations WHERE review_status='approved') AS target_cnaes,
            (SELECT count(*)::int FROM radar_cnae_curations WHERE review_status='pending') AS pending_cnaes,
            (SELECT count(*)::int FROM radar_cnae_segment_mappings) AS related_cnaes
     FROM contacts WHERE organization_id = $1`, [org.id],
  );
  res.json({ ...rows[0], discovery_status: Number(rows[0].customers_with_cnae) > 0 ? "completed" : "pending" });
}));

radarFrontend.get(["/prospects", "/prospects/nearby"], handle(async (req, res) => {
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const nearby = req.path.endsWith("/nearby");
  const limit = nearby ? 1000 : Math.min(25000, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 25000));
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (nearby && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
    res.status(400).json({ error: "Coordenadas inválidas." }); return;
  }
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT ${customerColumns}, 'new' AS status_label, raw_data->>'priority' AS priority,
         raw_data->>'segment' AS segment,
         CASE WHEN latitude IS NULL OR longitude IS NULL THEN NULL ELSE
           6371 * acos(LEAST(1, GREATEST(-1,
             cos(radians($2::float8)) * cos(radians(latitude::float8))
             * cos(radians(longitude::float8 - $3::float8))
             + sin(radians($2::float8)) * sin(radians(latitude::float8))))) END AS distance_km
       FROM contacts WHERE organization_id = $1 AND status = 'prospect'
     ) p WHERE NOT $4::boolean OR distance_km <= $5
     ORDER BY distance_km NULLS LAST, company_name LIMIT $6`,
    [org.id, nearby ? lat : 0, nearby ? lng : 0, nearby, Math.min(500, Math.max(1, Number(req.query.radiusKm) || 30)), limit],
  );
  res.json(rows.map((row: Record<string, unknown>) => ({ ...row, status: row.status_label })));
}));

radarFrontend.post("/prospects", handle(async (req, res) => {
  const parsed = z.object({
    companyName: z.string().trim().min(2).max(250),
    cnpj: z.string().max(32).optional(),
    city: z.string().trim().max(160).optional(),
    state: z.string().trim().max(2).optional(),
    address: z.string().trim().max(300).optional(),
    postalCode: z.string().trim().max(16).optional(),
    segment: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(2000).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Confira os dados do prospect." }); return; }
  const data = parsed.data;
  const cnpj = data.cnpj?.replace(/[^0-9]/g, "") || null;
  if (cnpj && cnpj.length !== 14) { res.status(400).json({ error: "O CNPJ precisa ter 14 dígitos." }); return; }
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM organizations WHERE id = $1 FOR NO KEY UPDATE", [org.id]);
    const result = await client.query(
      `WITH matched_territory AS (
         SELECT r.id,r.name,r.channel FROM commercial_regions r
         JOIN commercial_region_cities rc ON rc.region_id=r.id
         WHERE r.organization_id=$1 AND lower(rc.city)=lower($4) AND rc.state=$5
           AND ((r.channel='retail' AND rc.coverage_type='current') OR r.channel='wholesale')
         ORDER BY CASE r.channel WHEN 'retail' THEN 0 ELSE 1 END LIMIT 1
       ), territory AS (
         SELECT * FROM matched_territory UNION ALL
         SELECT r.id,r.name,r.channel FROM commercial_regions r WHERE r.organization_id=$1 AND r.name='Atacado · Sem região definida'
           AND NOT EXISTS (SELECT 1 FROM matched_territory) LIMIT 1
       )
       INSERT INTO contacts (organization_id, display_name, cnpj, city, state, address, postal_code, status, source_kind, raw_data,
         sales_channel,commercial_region_id,region_name)
       SELECT $1, $2, $3, $4, $5, $6, $7, 'prospect', 'radar_manual', $8,
         coalesce((SELECT channel FROM territory),'wholesale'),(SELECT id FROM territory),(SELECT name FROM territory)
       WHERE $3::text IS NULL OR NOT EXISTS (
         SELECT 1 FROM contacts WHERE organization_id = $1 AND regexp_replace(cnpj, '[^0-9]', '', 'g') = $3
       ) RETURNING id`,
      [org.id, data.companyName, cnpj, data.city || null, data.state?.toUpperCase() || null,
        data.address || null, data.postalCode || null, JSON.stringify({ segment: data.segment, notes: data.notes, priority: data.priority })],
    );
    await client.query("COMMIT");
    if (!result.rows[0]) { res.status(409).json({ error: "Já existe um cadastro no CRM com este CNPJ." }); return; }
    res.status(201).json(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

radarFrontend.get("/regions", handle(async (req, res) => {
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const radiusKm = Math.min(500, Math.max(1, Number(req.query.radiusKm) || 50));
  const { rows } = await pool.query(
    `SELECT r.id, r.name, r.channel, r.hub_city AS "hubCity", r.hub_state AS "hubState",
            r.hub_latitude::float8 AS latitude, r.hub_longitude::float8 AS longitude,
            r.hub_latitude::float8 AS "hubLatitude", r.hub_longitude::float8 AS "hubLongitude",
            r.seller_name AS "sellerName", r.specialist_name AS "specialistName",
            r.corporate_contact AS "corporateContact", r.construction_contact AS "constructionContact",
            r.source_label AS "sourceLabel",
            coalesce(jsonb_agg(jsonb_build_object('city',rc.city,'state',rc.state,'latitude',rc.latitude::float8,
              'longitude',rc.longitude::float8,'source',rc.coverage_type,'ddd',rc.ddd))
              FILTER (WHERE rc.id IS NOT NULL), '[]'::jsonb) AS cities
     FROM commercial_regions r LEFT JOIN commercial_region_cities rc ON rc.region_id=r.id
     WHERE r.organization_id=$1 AND r.active
     GROUP BY r.id ORDER BY CASE r.channel WHEN 'retail' THEN 0 ELSE 1 END, r.name`, [org.id],
  );
  res.json(rows.map((row: Record<string, any>) => {
    const hubLatitude = Number(row.hubLatitude), hubLongitude = Number(row.hubLongitude);
    const cities = (row.cities as Array<Record<string, any>>).map(city => {
      const latitude = Number(city.latitude), longitude = Number(city.longitude);
      let distanceKm = 0;
      if ([hubLatitude, hubLongitude, latitude, longitude].every(Number.isFinite)) {
        const radians = (value: number) => value * Math.PI / 180;
        const dLat = radians(latitude - hubLatitude), dLng = radians(longitude - hubLongitude);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(hubLatitude)) * Math.cos(radians(latitude)) * Math.sin(dLng / 2) ** 2;
        distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      }
      return { ...city, distanceKm };
    }).filter(city => row.channel === "wholesale" || city.distanceKm <= radiusKm);
    return { ...row, cities, radiusKm };
  }));
}));

radarFrontend.get("/visits", handle(async (_req, res) => {
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const { rows } = await pool.query(
    `SELECT v.id,v.contact_id,v.route_id,v.route_stop_id,v.opportunity_id,v.seller_name,v.visited_at,v.result,
            v.sale_outcome,v.loss_reason,v.next_action,v.notes,v.latitude::float8,v.longitude::float8,
            (v.photo_data IS NOT NULL) AS has_photo,c.display_name AS company_name,c.city
     FROM radar_visits v JOIN contacts c ON c.id = v.contact_id
     WHERE c.organization_id = $1 ORDER BY v.visited_at DESC LIMIT 500`, [org.id],
  );
  res.json(rows);
}));

radarFrontend.get("/agenda", handle(async (req, res) => {
  const period = z.enum(["day", "week", "month"]).safeParse(req.query.period);
  const date = z.string().date().safeParse(req.query.date);
  if (!period.success || !date.success) { res.status(400).json({ error: "Período ou data inválida." }); return; }
  const seller = String(req.query.seller ?? "").trim().slice(0, 160), region = id.safeParse(req.query.regionId);
  const org = await getDefaultOrganization(), pool = await getPool();
  const { rows } = await pool.query(
    `WITH bounds AS (SELECT CASE $3 WHEN 'day' THEN $2::date WHEN 'week' THEN date_trunc('week',$2::date)::date ELSE date_trunc('month',$2::date)::date END AS starts,
       CASE $3 WHEN 'day' THEN $2::date+1 WHEN 'week' THEN date_trunc('week',$2::date)::date+7 ELSE (date_trunc('month',$2::date)+interval '1 month')::date END AS ends)
     SELECT s.id AS route_stop_id,s.sequence_number,s.appointment_at,s.planned_duration_minutes,s.status AS stop_status,
       s.arrived_at,s.arrival_latitude::float8,s.arrival_longitude::float8,s.arrival_accuracy::float8,
       r.id AS route_id,r.name AS route_name,r.seller_name,r.status AS route_status,r.region_id,region.name AS region_name,
       c.id AS contact_id,c.display_name AS company_name,c.city,c.state,c.address,c.phone,
       v.id AS visit_id,v.result,v.next_action,v.visited_at
     FROM bounds b JOIN radar_routes r ON r.organization_id=$1 AND r.status<>'cancelled'
     JOIN radar_route_stops s ON s.route_id=r.id JOIN contacts c ON c.id=s.contact_id
     LEFT JOIN commercial_regions region ON region.id=r.region_id
     LEFT JOIN LATERAL(SELECT id,result,next_action,visited_at FROM radar_visits WHERE route_stop_id=s.id ORDER BY visited_at DESC LIMIT 1)v ON true
     WHERE s.appointment_at>=b.starts AND s.appointment_at<b.ends
       AND ($4='' OR r.seller_name ILIKE '%'||$4||'%') AND ($5::uuid IS NULL OR r.region_id=$5)
     ORDER BY s.appointment_at,s.sequence_number`,
    [org.id, date.data, period.data, seller, region.success ? region.data : null],
  );
  res.json(rows);
}));

radarFrontend.post("/route-stops/:id/arrival", handle(async (req, res) => {
  const stopId = id.safeParse(req.params.id), point = z.object({
    latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0).max(10000).nullish(),
  }).safeParse(req.body);
  if (!stopId.success || !point.success) { res.status(400).json({ error: "Parada ou localização inválida." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool();
  const { rows } = await pool.query(
    `UPDATE radar_route_stops s SET arrived_at=now(),arrival_latitude=$3,arrival_longitude=$4,arrival_accuracy=$5,arrival_by=$6,status='arrived',updated_at=now()
     FROM radar_routes r WHERE s.id=$1 AND r.id=s.route_id AND r.organization_id=$2 AND r.status IN ('ready','in_progress') AND s.status IN ('planned','arrived')
     RETURNING s.id,s.arrived_at`, [stopId.data, org.id, point.data.latitude, point.data.longitude, point.data.accuracy ?? null, res.locals.user.email]);
  if (!rows[0]) { res.status(409).json({ error: "A chegada só pode ser registrada em rota pronta ou em andamento." }); return; }
  res.json(rows[0]);
}));

export const stopMessageInput = z.object({ kind: z.enum(["confirmation", "reminder", "location"]) });
radarFrontend.post("/route-stops/:id/messages", handle(async (req, res) => {
  const stopId = id.safeParse(req.params.id), input = stopMessageInput.safeParse(req.body);
  if (!stopId.success || !input.success) { res.status(400).json({ error: "Parada ou tipo de mensagem inválido." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool();
  const item = (await pool.query(
    `SELECT s.id AS stop_id,s.appointment_at,r.id AS route_id,r.name AS route_name,r.seller_name,c.id AS contact_id,c.display_name,c.phone,c.address,c.city,c.state,c.postal_code
     FROM radar_route_stops s JOIN radar_routes r ON r.id=s.route_id JOIN contacts c ON c.id=s.contact_id
     WHERE s.id=$1 AND r.organization_id=$2`, [stopId.data, org.id],
  )).rows[0];
  if (!item) { res.status(404).json({ error: "Visita não encontrada." }); return; }
  const recipient = String(item.phone ?? "").replace(/\D/g, "");
  if (recipient.length < 10) { res.status(409).json({ error: "O cliente não possui WhatsApp válido no cadastro." }); return; }
  if (["confirmation", "reminder"].includes(input.data.kind)) {
    const exists = await pool.query("SELECT 1 FROM radar_message_dispatches WHERE route_stop_id=$1 AND kind=$2 AND status='sent'", [stopId.data, input.data.kind]);
    if (exists.rows[0]) { res.status(409).json({ error: "Esta mensagem já foi enviada para a visita." }); return; }
  }
  const when = new Date(item.appointment_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const destination = [item.display_name, item.address, item.postal_code, item.city, item.state].filter(Boolean).join(", ");
  const waze = `https://waze.com/ul?q=${encodeURIComponent(destination)}&navigate=yes&utm_source=radar_comercial`;
  const message = input.data.kind === "confirmation"
    ? `Olá, ${item.display_name}. Confirmamos a visita comercial da equipe Grupo ABR em ${when}. Se precisar reagendar, responda esta mensagem.`
    : input.data.kind === "reminder"
      ? `Olá, ${item.display_name}. Lembrete da visita comercial Grupo ABR agendada para ${when}. Até breve!`
      : `Local da visita ${item.route_name}: ${destination}\nWaze: ${waze}`;
  const dispatch = (await pool.query(
    `INSERT INTO radar_message_dispatches(organization_id,route_id,route_stop_id,contact_id,kind,recipient,message,sent_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [org.id, item.route_id, stopId.data, item.contact_id, input.data.kind, recipient, message, res.locals.user.email],
  )).rows[0];
  try {
    const owner = await getEvolutionInstanceForOwner(res.locals.user.email);
    if (!owner) throw new Error("Seu perfil não possui uma instância Evolution vinculada.");
    const result: any = await evolutionApi.sendText(owner.instanceName, recipient, message);
    const externalId = result?.key?.id ?? result?.data?.key?.id ?? result?.message?.key?.id ?? null;
    await saveOutgoingMessage({
      instanceName: owner.instanceName,
      ownerUserId: owner.userId,
      assignedTo: owner.email,
      phone: recipient,
      body: message,
      providedExternalId: externalId ?? undefined,
    });
    await pool.query("UPDATE radar_message_dispatches SET status='sent',external_id=$2,sent_at=now() WHERE id=$1", [dispatch.id, externalId]);
    res.status(201).json({ id: dispatch.id, status: "sent", externalId });
  } catch (error) {
    await pool.query("UPDATE radar_message_dispatches SET status='failed',error_message=$2 WHERE id=$1", [dispatch.id, error instanceof Error ? error.message.slice(0, 1000) : "Falha no envio"]);
    throw error;
  }
}));

radarFrontend.post("/routes/:id/share", handle(async (req, res) => {
  const routeId = id.safeParse(req.params.id), input = z.object({ recipient: z.string().transform(value => value.replace(/\D/g, "")).pipe(z.string().min(10).max(15)), kind: z.enum(["agenda", "summary"]).default("summary") }).safeParse(req.body);
  if (!routeId.success || !input.success) { res.status(400).json({ error: "Rota, destinatário ou tipo de compartilhamento inválido." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool();
  const route = (await pool.query("SELECT * FROM radar_routes WHERE id=$1 AND organization_id=$2", [routeId.data, org.id])).rows[0];
  if (!route) { res.status(404).json({ error: "Rota não encontrada." }); return; }
  const stops = (await pool.query(`SELECT s.sequence_number,s.appointment_at,c.display_name,c.address,c.postal_code,c.city,c.state FROM radar_route_stops s JOIN contacts c ON c.id=s.contact_id WHERE s.route_id=$1 ORDER BY s.sequence_number`, [routeId.data])).rows;
  const lines = [`${input.data.kind === "agenda" ? "Agenda" : "Resumo"} da rota: ${route.name}`, `Vendedor: ${route.seller_name || "não informado"}`, `Data: ${new Date(route.route_date).toLocaleDateString("pt-BR", { timeZone: "UTC" })}`, ""];
  for (const stop of stops) {
    const destination = [stop.display_name, stop.address, stop.postal_code, stop.city, stop.state].filter(Boolean).join(", ");
    lines.push(`${stop.sequence_number}. ${destination}`, `Waze: https://waze.com/ul?q=${encodeURIComponent(destination)}&navigate=yes&utm_source=radar_comercial`, "");
  }
  const message = lines.join("\n").trim();
  const dispatch = (await pool.query(`INSERT INTO radar_message_dispatches(organization_id,route_id,kind,recipient,message,sent_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [org.id, routeId.data, input.data.kind, input.data.recipient, message, res.locals.user.email])).rows[0];
  try {
    const owner = await getEvolutionInstanceForOwner(res.locals.user.email);
    if (!owner) throw new Error("Seu perfil não possui uma instância Evolution vinculada.");
    const result: any = await evolutionApi.sendText(owner.instanceName, input.data.recipient, message), externalId = result?.key?.id ?? result?.data?.key?.id ?? result?.message?.key?.id ?? null;
    await saveOutgoingMessage({
      instanceName: owner.instanceName,
      ownerUserId: owner.userId,
      assignedTo: owner.email,
      phone: input.data.recipient,
      body: message,
      providedExternalId: externalId ?? undefined,
    });
    await pool.query("UPDATE radar_message_dispatches SET status='sent',external_id=$2,sent_at=now() WHERE id=$1", [dispatch.id, externalId]);
    res.status(201).json({ id: dispatch.id, status: "sent", externalId });
  } catch (error) {
    await pool.query("UPDATE radar_message_dispatches SET status='failed',error_message=$2 WHERE id=$1", [dispatch.id, error instanceof Error ? error.message.slice(0,1000) : "Falha no envio"]);
    throw error;
  }
}));

radarFrontend.get("/message-dispatches", handle(async (req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool(), routeId = id.safeParse(req.query.routeId);
  const { rows } = await pool.query(`SELECT d.id,d.kind,d.recipient,d.status,d.external_id,d.error_message,d.sent_by,d.sent_at,d.created_at,c.display_name AS company_name,r.name AS route_name
    FROM radar_message_dispatches d LEFT JOIN contacts c ON c.id=d.contact_id LEFT JOIN radar_routes r ON r.id=d.route_id
    WHERE d.organization_id=$1 AND ($2::uuid IS NULL OR d.route_id=$2) ORDER BY d.created_at DESC LIMIT 500`, [org.id, routeId.success ? routeId.data : null]);
  res.json(rows);
}));

radarFrontend.get("/routes", handle(async (req, res) => {
  const org = await getDefaultOrganization(), pool = await getPool();
  const status = String(req.query.status ?? "");
  const { rows } = await pool.query(
    `SELECT r.id,r.name,r.route_date,r.start_time::text,r.seller_name,r.status,r.default_visit_duration_minutes,
       r.origin_name,r.destination_name,r.cancel_reason,r.completed_at,r.created_at,
       count(s.id)::int AS stop_count,count(s.id) FILTER(WHERE s.status='visited')::int AS visited_count,
       coalesce(jsonb_agg(jsonb_build_object('id',s.id,'contactId',s.contact_id,'sequence',s.sequence_number,
         'appointmentAt',s.appointment_at,'durationMinutes',s.planned_duration_minutes,'status',s.status,
         'companyName',c.display_name,'city',c.city,'state',c.state) ORDER BY s.sequence_number) FILTER(WHERE s.id IS NOT NULL),'[]'::jsonb) AS stops
     FROM radar_routes r LEFT JOIN radar_route_stops s ON s.route_id=r.id LEFT JOIN contacts c ON c.id=s.contact_id
     WHERE r.organization_id=$1 AND ($2='' OR r.status=$2)
     GROUP BY r.id ORDER BY r.route_date DESC,r.start_time DESC,r.created_at DESC LIMIT 200`,
    [org.id, status],
  );
  res.json(rows);
}));

radarFrontend.post("/routes", handle(async (req, res) => {
  const parsed = routeInput.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Confira o nome, a data e as paradas da rota." }); return; }
  const { name, routeDate, regionId, origin, destination, stops, startTime, visitDurationMinutes } = parsed.data;
  const sellerName = parsed.data.sellerName || res.locals.user.name || res.locals.user.email;
  const stopIds = stops.map(stop => stop.customerId ?? stop.prospectId);
  if (stopIds.some(value => !value) || new Set(stopIds).size !== stopIds.length) {
    res.status(400).json({ error: "Selecione paradas distintas da carteira do CRM." }); return;
  }
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const { rows } = await pool.query(
    `WITH valid_stops AS (
       SELECT c.id, s.position FROM unnest($4::uuid[]) WITH ORDINALITY s(id, position)
       JOIN contacts c ON c.id = s.id AND c.organization_id = $1
     ), route AS (
       INSERT INTO radar_routes (organization_id, name, route_date, region_id, seller_name, created_by, status,start_time,default_visit_duration_minutes,
         origin_name, origin_city, origin_state, origin_latitude, origin_longitude,
         destination_name, destination_city, destination_state, destination_latitude, destination_longitude)
       SELECT $1, $2, $3, $5, $6, $7, 'ready',$18::time,$19, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
       WHERE (SELECT count(*) FROM valid_stops) = cardinality($4::uuid[])
         AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM commercial_regions WHERE id = $5 AND organization_id = $1))
       RETURNING id
     ), saved AS (
       INSERT INTO radar_route_stops (route_id, contact_id, sequence_number,appointment_at,planned_duration_minutes)
       SELECT route.id, s.id, s.position,($3::date+$18::time)+(($19*s.position-$19)||' minutes')::interval,$19 FROM route CROSS JOIN valid_stops s
       RETURNING id,contact_id
     )
     SELECT id,(SELECT count(*)::int FROM saved) AS stops_created FROM route`,
    [org.id, name, routeDate, stopIds, regionId ?? null, sellerName, res.locals.user.email,
      origin?.name ?? null, origin?.city ?? null, origin?.state || null, origin?.latitude ?? null, origin?.longitude ?? null,
      destination?.name ?? null, destination?.city ?? null, destination?.state || null, destination?.latitude ?? null, destination?.longitude ?? null,
      startTime, visitDurationMinutes],
  );
  if (!rows[0]) { res.status(400).json({ error: "A região ou as paradas precisam pertencer à carteira do CRM." }); return; }
  res.status(201).json(rows[0]);
}));

radarFrontend.put("/routes/:id", handle(async (req, res) => {
  const routeId = id.safeParse(req.params.id), parsed = routeInput.safeParse(req.body);
  if (!routeId.success || !parsed.success) { res.status(400).json({ error: "Confira os dados e as paradas da rota." }); return; }
  const data = parsed.data, stopIds = data.stops.map(stop => stop.customerId ?? stop.prospectId);
  if (stopIds.some(value => !value) || new Set(stopIds).size !== stopIds.length) { res.status(400).json({ error: "Selecione paradas distintas." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool(), client = await pool.connect();
  try {
    await client.query("BEGIN");
    const route = (await client.query("SELECT * FROM radar_routes WHERE id=$1 AND organization_id=$2 FOR UPDATE", [routeId.data, org.id])).rows[0];
    if (!route) { await client.query("ROLLBACK"); res.status(404).json({ error: "Rota não encontrada." }); return; }
    if (!["draft", "ready"].includes(route.status)) { await client.query("ROLLBACK"); res.status(409).json({ error: "Somente rotas em rascunho ou prontas podem ser editadas." }); return; }
    const valid = (await client.query("SELECT id FROM contacts WHERE organization_id=$1 AND id=ANY($2::uuid[])", [org.id, stopIds])).rows;
    if (valid.length !== stopIds.length) { await client.query("ROLLBACK"); res.status(400).json({ error: "Há paradas fora da carteira do CRM." }); return; }
    await client.query("UPDATE radar_route_stops SET sequence_number=-sequence_number,updated_at=now() WHERE route_id=$1", [routeId.data]);
    await client.query(`UPDATE crm_opportunities o SET status='archived',updated_at=now() FROM radar_route_stops s
      WHERE o.route_stop_id=s.id AND s.route_id=$1 AND NOT(s.contact_id=ANY($2::uuid[]))`, [routeId.data, stopIds]);
    await client.query("DELETE FROM radar_route_stops WHERE route_id=$1 AND NOT(contact_id=ANY($2::uuid[]))", [routeId.data, stopIds]);
    const sellerName = data.sellerName || res.locals.user.name || res.locals.user.email;
    for (const [index, contactId] of stopIds.entries()) {
      const sequence = index + 1;
      let stop = (await client.query(
        `UPDATE radar_route_stops SET sequence_number=$3,appointment_at=($4::date+$5::time)+(($6*$3-$6)||' minutes')::interval,
           planned_duration_minutes=$6,updated_at=now() WHERE route_id=$1 AND contact_id=$2 RETURNING id`,
        [routeId.data, contactId, sequence, data.routeDate, data.startTime, data.visitDurationMinutes],
      )).rows[0];
      if (!stop) {
        stop = (await client.query(
          `INSERT INTO radar_route_stops(route_id,contact_id,sequence_number,appointment_at,planned_duration_minutes)
           VALUES($1,$2,$3,($4::date+$5::time)+(($6*$3-$6)||' minutes')::interval,$6) RETURNING id`,
          [routeId.data, contactId, sequence, data.routeDate, data.startTime, data.visitDurationMinutes],
        )).rows[0];
      }
    }
    const updated = (await client.query(
      `UPDATE radar_routes SET name=$2,route_date=$3,region_id=$4,seller_name=$5,start_time=$6,default_visit_duration_minutes=$7,
       origin_name=$8,origin_city=$9,origin_state=$10,origin_latitude=$11,origin_longitude=$12,
       destination_name=$13,destination_city=$14,destination_state=$15,destination_latitude=$16,destination_longitude=$17,updated_at=now()
       WHERE id=$1 RETURNING id`,
      [routeId.data, data.name, data.routeDate, data.regionId ?? null, sellerName, data.startTime, data.visitDurationMinutes,
        data.origin?.name ?? null, data.origin?.city ?? null, data.origin?.state ?? null, data.origin?.latitude ?? null, data.origin?.longitude ?? null,
        data.destination?.name ?? null, data.destination?.city ?? null, data.destination?.state ?? null, data.destination?.latitude ?? null, data.destination?.longitude ?? null],
    )).rows[0];
    await client.query(`INSERT INTO radar_route_events(route_id,event_type,details,created_by) VALUES($1,'edited',$2,$3)`,
      [routeId.data, JSON.stringify({ stops: stopIds.length }), res.locals.user.email]);
    await client.query("COMMIT"); res.json(updated);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

export const routeLifecycleInput = z.object({
  status: z.enum(["draft", "ready", "in_progress", "completed", "cancelled"]),
  cancelReason: z.string().trim().min(5).max(1000).optional(),
});

radarFrontend.patch("/routes/:id/status", handle(async (req, res) => {
  const routeId = id.safeParse(req.params.id), input = routeLifecycleInput.safeParse(req.body);
  if (!routeId.success || !input.success || (input.data.status === "cancelled" && !input.data.cancelReason)) {
    res.status(400).json({ error: "Status ou motivo de cancelamento inválido." }); return;
  }
  const allowed: Record<string, string[]> = { draft: ["ready", "cancelled"], ready: ["draft", "in_progress", "cancelled"], in_progress: ["completed", "cancelled"], completed: [], cancelled: ["draft"] };
  const org = await getDefaultOrganization(), pool = await getPool(), client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = (await client.query("SELECT * FROM radar_routes WHERE id=$1 AND organization_id=$2 FOR UPDATE", [routeId.data, org.id])).rows[0];
    if (!current) { await client.query("ROLLBACK"); res.status(404).json({ error: "Rota não encontrada." }); return; }
    if (!allowed[current.status]?.includes(input.data.status)) { await client.query("ROLLBACK"); res.status(409).json({ error: `A rota não pode passar de ${current.status} para ${input.data.status}.` }); return; }
    if (input.data.status === "completed") {
      const pending = Number((await client.query("SELECT count(*) FROM radar_route_stops WHERE route_id=$1 AND status<>'visited'", [routeId.data])).rows[0].count);
      if (pending > 0) { await client.query("ROLLBACK"); res.status(409).json({ error: `Ainda há ${pending} visita(s) sem relatório nesta rota.` }); return; }
    }
    const updated = (await client.query(
      `UPDATE radar_routes SET status=$2,cancel_reason=CASE WHEN $2='cancelled' THEN $3 ELSE NULL END,
       completed_at=CASE WHEN $2='completed' THEN now() ELSE NULL END,updated_at=now() WHERE id=$1 RETURNING *`,
      [routeId.data, input.data.status, input.data.cancelReason ?? null],
    )).rows[0];
    await client.query(`INSERT INTO radar_route_events(route_id,event_type,previous_status,new_status,details,created_by) VALUES($1,'status_changed',$2,$3,$4,$5)`,
      [routeId.data, current.status, input.data.status, JSON.stringify({ cancelReason: input.data.cancelReason ?? null }), res.locals.user.email]);
    await client.query("COMMIT"); res.json(updated);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

radarFrontend.patch("/routes/:id/reorder", handle(async (req, res) => {
  const routeId = id.safeParse(req.params.id), order = z.array(id).min(1).max(200).safeParse(req.body?.stopIds);
  if (!routeId.success || !order.success || new Set(order.data).size !== order.data.length) { res.status(400).json({ error: "Ordem de paradas inválida." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool();
  const result = await pool.query(
    `WITH route AS (SELECT id,start_time,route_date,default_visit_duration_minutes FROM radar_routes WHERE id=$1 AND organization_id=$2 AND status IN ('draft','ready')
        AND (SELECT count(*) FROM radar_route_stops WHERE route_id=$1)=jsonb_array_length($3::jsonb)),
      ordering AS (SELECT value::uuid AS id,ordinality::int AS position FROM jsonb_array_elements_text($3::jsonb) WITH ORDINALITY),
      valid AS (SELECT s.id,o.position FROM route r JOIN radar_route_stops s ON s.route_id=r.id JOIN ordering o ON o.id=s.id),
      updated AS (UPDATE radar_route_stops s SET sequence_number=-v.position,updated_at=now() FROM valid v WHERE s.id=v.id RETURNING s.id)
     UPDATE radar_route_stops s SET sequence_number=-s.sequence_number,
       appointment_at=(r.route_date+r.start_time)+((r.default_visit_duration_minutes*(-s.sequence_number)-r.default_visit_duration_minutes)||' minutes')::interval,updated_at=now()
     FROM route r WHERE s.route_id=r.id AND s.id IN (SELECT id FROM updated) RETURNING s.id,s.sequence_number`,
    [routeId.data, org.id, JSON.stringify(order.data)],
  );
  if (result.rows.length !== order.data.length) { res.status(409).json({ error: "A lista precisa conter todas as paradas válidas da rota." }); return; }
  res.json({ reordered: result.rows.length });
}));

radarFrontend.post("/routes/:id/duplicate", handle(async (req, res) => {
  const routeId = id.safeParse(req.params.id), routeDate = z.string().date().safeParse(req.body?.routeDate);
  if (!routeId.success || !routeDate.success) { res.status(400).json({ error: "Rota ou nova data inválida." }); return; }
  const org = await getDefaultOrganization(), pool = await getPool(), client = await pool.connect();
  try {
    await client.query("BEGIN");
    const source = (await client.query("SELECT * FROM radar_routes WHERE id=$1 AND organization_id=$2", [routeId.data, org.id])).rows[0];
    if (!source) { await client.query("ROLLBACK"); res.status(404).json({ error: "Rota não encontrada." }); return; }
    const copy = (await client.query(`INSERT INTO radar_routes(organization_id,name,route_date,seller_name,region_id,status,start_time,default_visit_duration_minutes,origin_name,origin_city,origin_state,origin_latitude,origin_longitude,destination_name,destination_city,destination_state,destination_latitude,destination_longitude,created_by)
      VALUES($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
      [org.id, `${source.name} - cópia`, routeDate.data, source.seller_name, source.region_id, source.start_time, source.default_visit_duration_minutes, source.origin_name, source.origin_city, source.origin_state, source.origin_latitude, source.origin_longitude, source.destination_name, source.destination_city, source.destination_state, source.destination_latitude, source.destination_longitude, res.locals.user.email])).rows[0];
    await client.query(`INSERT INTO radar_route_stops(route_id,contact_id,sequence_number,appointment_at,planned_duration_minutes,notes)
      SELECT $1,contact_id,sequence_number,($2::date+$3::time)+(($4*sequence_number-$4)||' minutes')::interval,planned_duration_minutes,notes FROM radar_route_stops WHERE route_id=$5 ORDER BY sequence_number`,
      [copy.id, routeDate.data, source.start_time, source.default_visit_duration_minutes, source.id]);
    await client.query(`INSERT INTO radar_route_events(route_id,event_type,details,created_by) VALUES($1,'duplicated',$2,$3)`, [copy.id, JSON.stringify({ sourceRouteId: source.id }), res.locals.user.email]);
    await client.query("COMMIT"); res.status(201).json(copy);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

radarFrontend.post("/visits", handle(async (req, res) => {
  const parsed = visitInput.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message || "Confira o relatório da visita." }); return; }
  const data = parsed.data;
  let photo: Buffer | null = null;
  if (data.photo) {
    photo = Buffer.from(data.photo.dataBase64, "base64");
    if (!photo.length || photo.length > 5 * 1024 * 1024) { res.status(400).json({ error: "A foto deve ter no máximo 5 MB." }); return; }
  }
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const contact = (await client.query("SELECT id,display_name FROM contacts WHERE id=$1 AND organization_id=$2 FOR UPDATE", [data.contactId, org.id])).rows[0];
    if (!contact) { await client.query("ROLLBACK"); res.status(404).json({ error: "Cliente não encontrado na carteira." }); return; }
    const stop = data.routeStopId
      ? (await client.query(`SELECT s.id,s.route_id FROM radar_route_stops s JOIN radar_routes r ON r.id=s.route_id
          WHERE s.id=$1 AND s.contact_id=$2 AND r.organization_id=$3 FOR UPDATE`, [data.routeStopId, data.contactId, org.id])).rows[0]
      : (await client.query(`SELECT s.id,s.route_id FROM radar_route_stops s JOIN radar_routes r ON r.id=s.route_id
          WHERE s.contact_id=$1 AND r.organization_id=$2 ORDER BY r.route_date DESC,s.created_at DESC LIMIT 1 FOR UPDATE`, [data.contactId, org.id])).rows[0];
    let opportunity = stop ? (await client.query("SELECT * FROM crm_opportunities WHERE route_stop_id=$1 FOR UPDATE", [stop.id])).rows[0] : null;
    const targetStageName = data.saleOutcome === "sale" ? "Ganho" : data.saleOutcome === "lost" ? "Perda" : null;
    if (targetStageName && opportunity) {
      const target = (await client.query("SELECT id FROM crm_pipeline_stages WHERE pipeline_id=$1 AND name=$2", [opportunity.pipeline_id, targetStageName])).rows[0];
      if (!target) throw new Error(`A etapa ${targetStageName} não existe no funil.`);
      opportunity = (await client.query(
        `UPDATE crm_opportunities SET stage_id=$2,status='closed',next_action=$3,updated_at=now() WHERE id=$1 RETURNING *`,
        [opportunity.id, target.id, data.saleOutcome === "lost" ? data.lossReason : data.nextAction || null],
      )).rows[0];
      if (data.saleOutcome === "sale") await client.query(
        `INSERT INTO crm_orders(opportunity_id,status,total) SELECT $1,'pending',coalesce(expected_value,0) FROM crm_opportunities
         WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM crm_orders WHERE opportunity_id=$1)`, [opportunity.id]);
    } else if (opportunity) {
      await client.query("UPDATE crm_opportunities SET next_action=$2,updated_at=now() WHERE id=$1", [opportunity.id, data.nextAction || null]);
    }
    if (data.nextAction) await client.query(
      `INSERT INTO crm_tasks(opportunity_id,contact_id,title,due_at,assigned_to)
       VALUES($1,$2,$3,$4,$5)`, [opportunity?.id ?? null, data.contactId, data.nextAction, data.nextActionAt ?? null, res.locals.user.name || res.locals.user.email]);
    const inserted = await client.query(
      `INSERT INTO radar_visits (contact_id,route_id,route_stop_id,opportunity_id,seller_name,result,sale_outcome,loss_reason,next_action,notes,
         latitude,longitude,location_accuracy,photo_data,photo_mime,photo_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [data.contactId, stop?.route_id ?? null, stop?.id ?? null, opportunity?.id ?? null, res.locals.user.name || res.locals.user.email || "Vendedor externo",
        data.result, data.saleOutcome, data.saleOutcome === "lost" ? data.lossReason : null, data.nextAction || null, data.notes || null,
        data.latitude ?? null, data.longitude ?? null, data.locationAccuracy ?? null, photo, data.photo?.mime ?? null, data.photo?.name ?? null],
    );
    if (stop) await client.query("UPDATE radar_route_stops SET status='visited',notes=coalesce($2,notes) WHERE id=$1", [stop.id, data.notes || data.lossReason || null]);
    await client.query("COMMIT");
    res.status(201).json({ ...inserted.rows[0], opportunityId: opportunity?.id ?? null, outcome: data.saleOutcome });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}));

radarFrontend.get("/visits/:id/photo", handle(async (req, res) => {
  const visit = id.safeParse(req.params.id);
  if (!visit.success) { res.status(400).json({ error: "Visita inválida." }); return; }
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const { rows } = await pool.query(
    `SELECT v.photo_data,v.photo_mime,v.photo_name FROM radar_visits v JOIN contacts c ON c.id=v.contact_id
     WHERE v.id=$1 AND c.organization_id=$2 AND v.photo_data IS NOT NULL`, [visit.data, org.id]);
  if (!rows[0]) { res.status(404).json({ error: "Foto não encontrada." }); return; }
  res.setHeader("Content-Type", rows[0].photo_mime || "application/octet-stream");
  res.setHeader("Content-Disposition", `inline; filename="${String(rows[0].photo_name || "visita").replace(/[^a-zA-Z0-9._-]/g, "_")}"`);
  res.send(rows[0].photo_data);
}));

radarFrontend.get("/routes/:id/navigation", handle(async (req, res) => {
  const route = id.safeParse(req.params.id);
  if (!route.success) { res.status(400).json({ error: "Rota inválida." }); return; }
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const { rows } = await pool.query(
    `SELECT s.id,s.appointment_at,s.planned_duration_minutes,s.status AS stop_status, CASE WHEN c.status <> 'prospect' THEN c.id END AS customer_id,
            CASE WHEN c.status = 'prospect' THEN c.id END AS prospect_id,
            c.display_name AS company_name, c.city, c.state, c.address,
            c.latitude::float8, c.longitude::float8,
            coalesce(c.raw_data->'geocoding'->>'accuracy','municipality_center') AS location_accuracy
     FROM radar_routes r JOIN radar_route_stops s ON s.route_id = r.id
     JOIN contacts c ON c.id = s.contact_id AND c.organization_id = r.organization_id
     WHERE r.id = $1 AND r.organization_id = $2 ORDER BY s.sequence_number`, [route.data, org.id],
  );
  if (!rows.length) { res.status(404).json({ error: "Rota não encontrada." }); return; }
  const routes = await pool.query(
    `SELECT name,route_date,start_time::text,seller_name,region_id,status,default_visit_duration_minutes,
            origin_name, origin_city, origin_state, origin_latitude, origin_longitude,
            destination_name, destination_city, destination_state, destination_latitude, destination_longitude
     FROM radar_routes WHERE id = $1 AND organization_id = $2`, [route.data, org.id],
  );
  if (!routes.rows[0]) { res.status(404).json({ error: "Rota não encontrada." }); return; }
  res.json({ route: routes.rows[0], stops: rows });
}));

radarFrontend.use(radarIntelligence);
radarFrontend.use((_req, res) => { res.status(501).json({ error: "Esta operação do Radar ainda não foi integrada ao CRM." }); });
radarFrontend.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[Radar Comercial]", error);
  res.status(500).json({ error: "Não foi possível acessar os dados do Radar no CRM." });
});
