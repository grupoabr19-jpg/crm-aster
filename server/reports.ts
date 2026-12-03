import { getPool } from "./db";

export function normalizeReportDays(days: number) {
  return [7, 30, 90, 365].includes(days) ? days : 30;
}

export async function detailedReports(requestedDays = 30) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const days = normalizeReportDays(requestedDays);
  const args = [days];
  const [summary, sellers, departments, funnel, customers, products, cnaes] = await Promise.all([
    pool.query(`SELECT
      count(*) FILTER (WHERE c.status='open')::int AS open_conversations,
      count(*) FILTER (WHERE c.status='waiting')::int AS waiting_conversations,
      count(*) FILTER (WHERE c.status='closed' AND c.closed_at>=now()-($1::text||' days')::interval)::int AS closed_conversations,
      round(coalesce(avg(extract(epoch FROM (c.first_responded_at-c.created_at))/60) FILTER (WHERE c.first_responded_at IS NOT NULL AND c.created_at>=now()-($1::text||' days')::interval),0)::numeric,1) AS first_response_minutes,
      round(coalesce(avg(extract(epoch FROM (c.closed_at-c.created_at))/60) FILTER (WHERE c.closed_at IS NOT NULL AND c.created_at>=now()-($1::text||' days')::interval),0)::numeric,1) AS handling_minutes,
      (SELECT count(*)::int FROM contacts WHERE status='active') AS active_contacts,
      (SELECT count(*)::int FROM contacts WHERE status<>'active') AS inactive_contacts,
      (SELECT count(*)::int FROM contacts WHERE reactivation_status IN ('reactivated','responded')) AS reactivated_contacts,
      (SELECT count(*)::int FROM crm_quotes WHERE status IN ('draft','sent','open')) AS open_quotes,
      (SELECT count(*)::int FROM crm_quotes WHERE status IN ('approved','won')) AS won_quotes,
      (SELECT count(*)::int FROM crm_quotes WHERE status IN ('rejected','lost','expired')) AS lost_quotes,
      (SELECT count(*)::int FROM radar_visits WHERE visited_at>=now()-($1::text||' days')::interval) AS completed_visits,
      (SELECT count(*)::int FROM radar_routes WHERE status='completed' AND coalesce(completed_at,updated_at)>=now()-($1::text||' days')::interval) AS completed_routes,
      (SELECT count(*)::int FROM contacts WHERE source_kind='prospect' AND created_at>=now()-($1::text||' days')::interval) AS new_prospects,
      (SELECT coalesce(sum(total),0) FROM crm_orders WHERE status='delivered' AND coalesce(delivered_at,updated_at)>=now()-($1::text||' days')::interval) AS delivered_revenue
      FROM crm_conversations c`, args),
    pool.query(`WITH sales AS (
      SELECT coalesce(nullif(owner_name,''),'Sem vendedor') AS seller,count(*)::int AS opportunities,
        count(*) FILTER (WHERE status='closed' AND stage_id IN (SELECT id FROM crm_pipeline_stages WHERE lower(name)='ganho'))::int AS won
      FROM crm_opportunities WHERE created_at>=now()-($1::text||' days')::interval GROUP BY 1
    ), orders AS (
      SELECT coalesce(nullif(seller_name,''),'Sem vendedor') AS seller,count(DISTINCT order_number)::int AS orders
      FROM production_orders WHERE coalesce(order_date,created_at::date)>=current_date-$1::int GROUP BY 1
    ) SELECT coalesce(s.seller,o.seller) AS seller,coalesce(s.opportunities,0)::int AS opportunities,coalesce(s.won,0)::int AS won,coalesce(o.orders,0)::int AS orders,
      CASE WHEN coalesce(s.opportunities,0)>0 THEN round(100.0*coalesce(s.won,0)/s.opportunities,1) ELSE 0 END AS conversion
      FROM sales s FULL JOIN orders o ON lower(o.seller)=lower(s.seller) ORDER BY won DESC,orders DESC,seller LIMIT 100`, args),
    pool.query(`SELECT coalesce(d.name,'Sem departamento') AS department,count(*)::int AS conversations,
      count(*) FILTER (WHERE c.status='closed')::int AS closed,
      round(coalesce(avg(extract(epoch FROM (c.first_responded_at-c.created_at))/60) FILTER (WHERE c.first_responded_at IS NOT NULL),0)::numeric,1) AS first_response_minutes,
      round(coalesce(avg(extract(epoch FROM (c.closed_at-c.created_at))/60) FILTER (WHERE c.closed_at IS NOT NULL),0)::numeric,1) AS handling_minutes
      FROM crm_conversations c LEFT JOIN crm_departments d ON d.id=c.assigned_department_id
      WHERE c.created_at>=now()-($1::text||' days')::interval GROUP BY d.name ORDER BY conversations DESC`, args),
    pool.query(`SELECT s.name AS stage,s.position,count(o.id)::int AS opportunities,
      coalesce(sum(o.expected_value),0) AS expected_value
      FROM crm_pipeline_stages s LEFT JOIN crm_opportunities o ON o.stage_id=s.id AND o.created_at>=now()-($1::text||' days')::interval
      GROUP BY s.id,s.name,s.position ORDER BY s.position`, args),
    pool.query(`SELECT c.id,c.display_name AS customer,coalesce(c.cnpj,'') AS cnpj,
      round(sum(CASE WHEN (l.record_data->>'amount')~'^-?[0-9]+(\\.[0-9]+)?$' THEN (l.record_data->>'amount')::numeric ELSE 0 END),2) AS revenue,
      count(DISTINCT l.order_number)::int AS orders
      FROM production_import_lines l JOIN contacts c ON c.id=l.contact_id
      WHERE coalesce(CASE WHEN (l.record_data->>'lastPurchase')~'^\\d{4}-\\d{2}-\\d{2}' THEN left(l.record_data->>'lastPurchase',10)::date END,l.updated_at::date)>=current_date-$1::int
      GROUP BY c.id,c.display_name,c.cnpj ORDER BY revenue DESC LIMIT 50`, args),
    pool.query(`SELECT coalesce(nullif(l.record_data->>'item',''),nullif(l.record_data->>'product',''),nullif(l.record_data->>'description',''),'Não informado') AS product,
      round(sum(CASE WHEN (l.record_data->>'amount')~'^-?[0-9]+(\\.[0-9]+)?$' THEN (l.record_data->>'amount')::numeric ELSE 0 END),2) AS revenue,
      count(DISTINCT l.order_number)::int AS orders,count(DISTINCT l.contact_id)::int AS customers
      FROM production_import_lines l
      WHERE coalesce(CASE WHEN (l.record_data->>'lastPurchase')~'^\\d{4}-\\d{2}-\\d{2}' THEN left(l.record_data->>'lastPurchase',10)::date END,l.updated_at::date)>=current_date-$1::int
      GROUP BY 1 ORDER BY revenue DESC LIMIT 50`, args),
    pool.query(`SELECT coalesce(nullif(c.primary_cnae,''),'Não informado') AS cnae,coalesce(max(c.cnae_description),'Sem descrição') AS description,
      count(DISTINCT o.id)::int AS opportunities,count(DISTINCT c.id)::int AS contacts,
      count(DISTINCT o.id) FILTER (WHERE o.status='closed' AND o.stage_id IN (SELECT id FROM crm_pipeline_stages WHERE lower(name)='ganho'))::int AS won
      FROM contacts c JOIN crm_opportunities o ON o.contact_id=c.id
      WHERE o.created_at>=now()-($1::text||' days')::interval GROUP BY coalesce(nullif(c.primary_cnae,''),'Não informado') ORDER BY opportunities DESC LIMIT 50`, args),
  ]);
  return { days, summary: summary.rows[0], sellers: sellers.rows, departments: departments.rows, funnel: funnel.rows, customers: customers.rows, products: products.rows, cnaes: cnaes.rows };
}
