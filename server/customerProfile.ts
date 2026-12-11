import { getDefaultOrganization, getPool } from "./db";
import { listCustomerMessages } from "./conversations";

type TimelineEvent = { key: string; kind: string; label: string; detail?: string | null; date: Date | string | null };

export async function customerProfile(
  id: string,
  email?: string | null,
  userId?: number,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const org = await getDefaultOrganization();
  const contactResult = await pool.query(
    `SELECT c.*,r.name AS commercial_region_name,r.channel AS region_channel,r.seller_name AS external_seller,
            r.specialist_name,r.hub_city,r.hub_state
     FROM contacts c LEFT JOIN commercial_regions r ON r.id=c.commercial_region_id
     WHERE c.id=$1 AND c.organization_id=$2`, [id, org.id]);
  const contact = contactResult.rows[0];
  if (!contact) throw new Error("Cliente não encontrado");

  const [orders, opportunities, quotes, commercialOrders, responses, scheduledVisits, completedVisits, followups, productsResult] = await Promise.all([
    pool.query(
      `SELECT order_number,order_date,approval_date,channel,seller_name,unit_name,raw_data
       FROM production_orders WHERE organization_id=$2 AND (contact_id=$3 OR
         (contact_id IS NULL AND lower(customer_name)=lower($1) AND NOT EXISTS
           (SELECT 1 FROM contacts WHERE organization_id=$2 AND id<>$3 AND lower(display_name)=lower($1))))
       ORDER BY order_date DESC NULLS LAST LIMIT 100`, [contact.display_name, org.id, id]),
    pool.query(
      `SELECT o.id,o.title,o.expected_value,o.status,o.source,o.next_action,o.route_stop_id,
              s.name AS stage_name,o.updated_at
       FROM crm_opportunities o JOIN crm_pipeline_stages s ON s.id=o.stage_id
       WHERE o.contact_id=$1 ORDER BY o.updated_at DESC LIMIT 50`, [id]),
    pool.query(
      `SELECT q.id,q.version,q.status,q.total,q.created_at,o.title FROM crm_quotes q
       JOIN crm_opportunities o ON o.id=q.opportunity_id
       WHERE o.contact_id=$1 ORDER BY q.created_at DESC LIMIT 50`, [id]),
    pool.query(
      `SELECT p.id,p.external_number,p.status,p.total,p.invoiced_at,p.delivered_at,p.created_at
       FROM crm_orders p LEFT JOIN crm_quotes q ON q.id=p.quote_id
       JOIN crm_opportunities o ON o.id=coalesce(p.opportunity_id,q.opportunity_id)
       WHERE o.contact_id=$1 ORDER BY p.created_at DESC LIMIT 50`, [id]),
    pool.query("SELECT id,record_data,created_at FROM imported_form_responses WHERE contact_id=$1 AND organization_id=$2 ORDER BY created_at DESC LIMIT 50", [id, org.id]),
    pool.query(
      `SELECT s.id,s.appointment_at,s.created_at,r.name AS route_name
       FROM radar_route_stops s JOIN radar_routes r ON r.id=s.route_id
       WHERE s.contact_id=$1 AND r.organization_id=$2 AND s.appointment_at IS NOT NULL
       ORDER BY s.appointment_at DESC LIMIT 50`, [id, org.id]),
    pool.query(
      `SELECT v.id,v.visited_at,v.result,v.sale_outcome,v.loss_reason,v.next_action,v.notes,v.seller_name,
              r.name AS route_name,(v.photo_data IS NOT NULL) AS has_photo
       FROM radar_visits v LEFT JOIN radar_routes r ON r.id=v.route_id
       WHERE v.contact_id=$1 ORDER BY v.visited_at DESC LIMIT 50`, [id]),
    pool.query("SELECT id,due_at,notes,status,created_at FROM crm_followups WHERE contact_id=$1 ORDER BY created_at DESC LIMIT 50", [id]),
    pool.query(
      `SELECT coalesce(nullif(record_data->>'item',''),nullif(record_data->>'product',''),nullif(record_data->>'description','')) AS name,
              count(*)::int AS count
       FROM production_import_lines WHERE contact_id=$1
       GROUP BY 1 HAVING coalesce(nullif(record_data->>'item',''),nullif(record_data->>'product',''),nullif(record_data->>'description','')) IS NOT NULL
       ORDER BY count(*) DESC,name LIMIT 10`, [id]),
  ]);

  const metricsResult = await pool.query(`
    WITH imported AS (
      SELECT order_number,max((record_data->>'lastPurchase')::date)::timestamptz AS invoiced_at,
             sum((record_data->>'amount')::numeric) AS total
      FROM production_import_lines WHERE contact_id=$1 GROUP BY order_number
    ), all_invoices AS (
      SELECT order_number,invoiced_at,total FROM imported WHERE invoiced_at IS NOT NULL
      UNION ALL
      SELECT p.external_number,p.invoiced_at,p.total FROM crm_orders p LEFT JOIN crm_quotes q ON q.id=p.quote_id
      JOIN crm_opportunities o ON o.id=coalesce(p.opportunity_id,q.opportunity_id)
      WHERE o.contact_id=$1 AND p.invoiced_at IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM imported i WHERE i.order_number=p.external_number)
    ), invoices AS (
      SELECT invoiced_at,total,lag(invoiced_at) OVER (ORDER BY invoiced_at,total) AS previous_invoice FROM all_invoices
    )
    SELECT max(invoiced_at) AS last_purchase_at,avg(total)::float8 AS average_ticket,
           (avg(extract(epoch FROM (invoiced_at-previous_invoice)))/86400)::float8 AS average_days,
           count(*)::int AS purchase_count,coalesce(sum(total),0)::float8 AS lifetime_value
    FROM invoices`, [id]);
  const metrics = metricsResult.rows[0] as {
    last_purchase_at: Date | null; average_ticket: number | null; average_days: number | null;
    purchase_count: number; lifetime_value: number;
  };
  if (!metrics.last_purchase_at && contact.last_purchase_at) metrics.last_purchase_at = contact.last_purchase_at;
  const importedMetrics = contact.raw_data?.import_metrics ?? {};
  if (metrics.average_ticket === null && importedMetrics.averageTicket != null) metrics.average_ticket = Number(importedMetrics.averageTicket);
  if (!metrics.purchase_count && importedMetrics.purchases != null) metrics.purchase_count = Number(importedMetrics.purchases);
  if (!metrics.lifetime_value && importedMetrics.historicalAmount != null) metrics.lifetime_value = Number(importedMetrics.historicalAmount);

  const events: TimelineEvent[] = [];
  for (const response of responses.rows) events.push({
    key: `response-${response.id}`, kind: "response", label: response.record_data.outcome || "Atendimento importado",
    detail: response.record_data.notes || null, date: response.created_at,
  });
  for (const visit of scheduledVisits.rows) events.push({
    key: `scheduled-visit-${visit.id}`, kind: "visit_scheduled", label: "Visita agendada",
    detail: [visit.route_name, new Date(visit.appointment_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })].filter(Boolean).join(" · "), date: visit.created_at,
  });
  for (const visit of completedVisits.rows) events.push({
    key: `visit-${visit.id}`, kind: "visit", label: visit.result,
    detail: [visit.sale_outcome === "lost" ? visit.loss_reason : visit.next_action, visit.route_name, visit.seller_name].filter(Boolean).join(" · "), date: visit.visited_at,
  });
  const messages = await listCustomerMessages(id, email, userId, canManage);
  for (const item of messages) events.push({
    key: `whatsapp-${item.id}`, kind: "whatsapp", label: item.direction === "outbound" ? "WhatsApp enviado" : "WhatsApp recebido",
    detail: item.reactionEmoji || item.body || "Mensagem de mídia", date: item.createdAt,
  });
  for (const item of followups.rows) events.push({ key: `followup-${item.id}`, kind: "followup", label: "Follow-up agendado", detail: item.notes, date: item.created_at });
  for (const item of opportunities.rows) events.push({ key: `opportunity-${item.id}`, kind: "opportunity", label: `${item.title} · ${item.stage_name}`, detail: item.next_action, date: item.updated_at });
  for (const item of quotes.rows) events.push({ key: `quote-${item.id}`, kind: "quote", label: `Cotação criada · ${item.title}`, detail: `Versão ${item.version} · ${item.status}`, date: item.created_at });
  for (const item of commercialOrders.rows) {
    const label = item.external_number || item.id.slice(0, 8);
    events.push({ key: `order-${item.id}`, kind: "order", label: `Pedido comercial · ${label}`, detail: item.status, date: item.created_at });
    if (item.invoiced_at) events.push({ key: `invoice-${item.id}`, kind: "invoice", label: `Pedido faturado · ${label}`, date: item.invoiced_at });
    if (item.delivered_at) events.push({ key: `delivery-${item.id}`, kind: "delivery", label: `Pedido entregue · ${label}`, date: item.delivered_at });
  }
  for (const item of orders.rows) if (item.order_date) events.push({ key: `production-${item.order_number}`, kind: "production", label: `Pedido importado · ${item.order_number}`, detail: item.channel, date: item.order_date });
  const timeline = events.filter(item => item.date !== null)
    .sort((left, right) => new Date(right.date!).getTime() - new Date(left.date!).getTime()).slice(0, 100);

  const topProducts = productsResult.rows as Array<{ name: string; count: number }>;
  const recommendations = topProducts.length ? [
    `Repor ou ampliar: ${topProducts[0].name}`,
    `Oferecer itens complementares ao consumo de ${topProducts[0].name}`,
    metrics.average_days ? `Programar contato em aproximadamente ${Math.round(metrics.average_days)} dias` : "Criar follow-up de recompra com base no histórico",
  ] : ["Importar histórico de produtos para gerar recomendações"];

  return {
    contact, orders: orders.rows, opportunities: opportunities.rows, quotes: quotes.rows,
    commercialOrders: commercialOrders.rows, messages, completedVisits: completedVisits.rows,
    metrics, timeline, topProducts, recommendations,
  };
}
