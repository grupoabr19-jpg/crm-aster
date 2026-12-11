import { getDefaultOrganization, getPool } from "./db";

type Actor = { id: number; name?: string | null; email?: string | null; role: string };
type DashboardFilters = {
  startDate: string;
  endDate: string;
  departmentId?: string;
  userId?: number;
  status?: "all" | "open" | "waiting" | "closed";
  sector?: string;
  seller?: string;
};
type NumericValue = number | string | null;
type DepartmentMetric = {
  name: string;
  total: number;
  in_progress: number;
  pending: number;
  awaiting_human: number;
  without_assignee: number;
  closed: number;
  transfers: number;
  contingency_transfers: number;
  callbacks: number;
  overdue_callbacks: number;
  average_handling_minutes: NumericValue;
  first_sla_rate: NumericValue;
  resolution_sla_rate: NumericValue;
  average_satisfaction: NumericValue;
  nps: NumericValue;
  survey_responses: number;
};
type AttendantMetric = {
  name: string;
  email: string | null;
  total: number;
  assumed: number;
  closed: number;
  pending: number;
  replies: number;
  average_response_minutes: NumericValue;
  average_satisfaction: NumericValue;
  nps: NumericValue;
  survey_responses: number;
};
type TargetRecord = {
  id: string;
  month: string;
  scopeType: string;
  scopeKey: string;
  amount: NumericValue;
  updatedAt: Date | string;
  updatedBy: string | null;
};
type TargetHistoryRecord = {
  id: number;
  targetId: string;
  month: string;
  scopeType: string;
  scopeKey: string;
  beforeAmount: NumericValue;
  afterAmount: NumericValue;
  createdAt: Date | string;
  changedBy: string;
};

function isManager(actor: Actor) {
  return actor.role === "admin" || actor.role === "supervisor";
}

function asMoney(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

export async function managementDashboard(filters: DashboardFilters, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const organization = await getDefaultOrganization();
  const canSeeTeam = isManager(actor);
  const ownerId = canSeeTeam ? filters.userId ?? null : actor.id;
  const departmentId = canSeeTeam ? filters.departmentId ?? null : null;
  const status = filters.status ?? "all";
  const start = new Date(`${filters.startDate}T00:00:00Z`);
  const end = new Date(`${filters.endDate}T00:00:00Z`);
  const periodDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const previousEnd = new Date(start.getTime() - 86_400_000).toISOString().slice(0, 10);
  const previousStart = new Date(start.getTime() - periodDays * 86_400_000).toISOString().slice(0, 10);

  const attendanceParams = [filters.startDate, filters.endDate, departmentId, ownerId, status];
  const npsFilters = [filters.startDate, filters.endDate, departmentId, ownerId, canSeeTeam, actor.id, actor.email ?? "", status];
  const npsResponsesCte = `WITH nps_responses AS (
    SELECT s.id::text AS id,'nps'::text AS "surveyType",'NPS institucional'::text AS "surveyLabel",s.score,s.comment,s.responded_at,coalesce(ct.display_name,c.display_name,ct.legal_name,'Contato') AS "contactName",c.phone,
      s.department_id,d.name AS department,coalesce(nullif(s.seller_name,''),u.name,c.assigned_to,'Unassigned') AS collaborator,
      c.id AS "conversationId",c.evolution_owner_user_id AS owner_user_id,c.assigned_to,c.status,(s.score<=6) AS needs_contact
    FROM crm_service_surveys s
    JOIN crm_lifecycle_automation_runs r ON r.id=s.run_id
    JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id AND t.kind='nps'
    LEFT JOIN crm_conversations c ON c.id=s.conversation_id
    LEFT JOIN contacts ct ON ct.id=s.contact_id
    LEFT JOIN crm_departments d ON d.id=s.department_id
    LEFT JOIN users u ON lower(u.email)=lower(c.assigned_to)
    WHERE s.score IS NOT NULL AND s.responded_at IS NOT NULL
    UNION ALL
    SELECT e.id::text AS id,f.trigger_type AS "surveyType",
      CASE f.trigger_type WHEN 'commercial_service_closed' THEN 'Atendimento comercial' WHEN 'delivery_confirmed' THEN 'Pós-venda · entrega' WHEN 'sac_resolution' THEN 'Resolução SAC' ELSE 'NPS institucional' END AS "surveyLabel",
      CASE WHEN f.trigger_type='manual_nps' AND (e.context->'answers'->>'nps_nota') ~ '^(10|[0-9])$' THEN (e.context->'answers'->>'nps_nota')::int
           WHEN f.trigger_type<>'manual_nps' AND coalesce(e.context->'answers'->>'satisfacao_nota',e.context->'answers'->>'entrega_nota',e.context->'answers'->>'sac_nota') ~ '^[1-5]$' THEN coalesce(e.context->'answers'->>'satisfacao_nota',e.context->'answers'->>'entrega_nota',e.context->'answers'->>'sac_nota')::int END AS score,
      nullif(coalesce(e.context->'answers'->>'nps_comentario',e.context->'answers'->>'satisfacao_motivo',e.context->'answers'->>'entrega_motivo',e.context->'answers'->>'sac_motivo',e.context->'answers'->>'sac_pendente'),'') AS comment,e.completed_at AS responded_at,
      c.display_name AS "contactName",c.phone,c.assigned_department_id AS department_id,coalesce(d.name,'Sem departamento') AS department,
      coalesce(u.name,c.assigned_to,'Unassigned') AS collaborator,c.id AS "conversationId",c.evolution_owner_user_id AS owner_user_id,c.assigned_to,c.status,
      CASE WHEN f.trigger_type='manual_nps' THEN CASE WHEN (e.context->'answers'->>'nps_nota') ~ '^(10|[0-9])$' THEN (e.context->'answers'->>'nps_nota')::int<=6 ELSE false END
        WHEN f.trigger_type='sac_resolution' AND coalesce(e.context->'answers'->>'sac_resolvido','') !~* '^sim' THEN true
        ELSE CASE WHEN coalesce(e.context->'answers'->>'satisfacao_nota',e.context->'answers'->>'entrega_nota',e.context->'answers'->>'sac_nota') ~ '^[1-5]$'
          THEN coalesce(e.context->'answers'->>'satisfacao_nota',e.context->'answers'->>'entrega_nota',e.context->'answers'->>'sac_nota')::int<=3 ELSE false END END AS needs_contact
    FROM crm_bot_executions e
    JOIN crm_bot_flows f ON f.id=e.flow_id AND f.trigger_type IN ('manual_nps','commercial_service_closed','delivery_confirmed','sac_resolution')
    JOIN crm_conversations c ON concat(c.evolution_instance_name,':',c.external_key)=e.external_key
    LEFT JOIN crm_departments d ON d.id=c.assigned_department_id
    LEFT JOIN users u ON lower(u.email)=lower(c.assigned_to)
    WHERE e.status='completed' AND e.completed_at IS NOT NULL
      AND ((f.trigger_type='manual_nps' AND (e.context->'answers'->>'nps_nota') ~ '^(10|[0-9])$') OR
           (f.trigger_type<>'manual_nps' AND coalesce(e.context->'answers'->>'satisfacao_nota',e.context->'answers'->>'entrega_nota',e.context->'answers'->>'sac_nota') ~ '^[1-5]$') OR
           (f.trigger_type='sac_resolution' AND nullif(e.context->'answers'->>'sac_pendente','') IS NOT NULL))
  )`;
  const npsWhere = `responded_at >= $1::date AND responded_at < ($2::date + interval '1 day')
    AND ($3::uuid IS NULL OR department_id=$3)
    AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND (lower(uf.name)=lower(collaborator) OR lower(uf.email)=lower(collaborator) OR lower(uf.email)=lower(assigned_to) OR owner_user_id=uf.id)))
    AND ($5::boolean OR owner_user_id=$6 OR lower(assigned_to)=lower($7))
    AND ($8='all' OR status=$8)`;
  const [summary, departments, attendants, sales, targets, departmentOptions, userOptions, transfers, callbackMetrics, dataFreshness, surveyDispatches, npsSummary, npsAlerts] = await Promise.all([
    pool.query(
      `WITH period AS (
         SELECT c.* FROM crm_conversations c
         WHERE c.created_at >= $1::date AND c.created_at < ($2::date + interval '1 day')
           AND ($3::uuid IS NULL OR c.assigned_department_id=$3)
           AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
           AND ($5='all' OR c.status=$5)
       ), satisfaction AS (
         SELECT count(*)::int AS responses,
           avg(s.score)::numeric(8,2) AS average,
           count(*) FILTER (WHERE s.score >= 9)::int AS promoters,
           count(*) FILTER (WHERE s.score BETWEEN 7 AND 8)::int AS passives,
           count(*) FILTER (WHERE s.score <= 6)::int AS detractors
         FROM crm_service_surveys s
         JOIN period p ON p.id=s.conversation_id
         WHERE s.responded_at >= $1::date AND s.responded_at < ($2::date + interval '1 day')
       )
       SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status='open')::int AS in_progress,
         count(*) FILTER (WHERE status='closed')::int AS closed,
         count(*) FILTER (WHERE status='waiting')::int AS pending,
         count(*) FILTER (WHERE status IN ('open','waiting') AND ai_mode='assist' AND assigned_to IS NULL)::int AS awaiting_human,
         count(*) FILTER (WHERE status IN ('open','waiting') AND assigned_to IS NULL)::int AS without_assignee,
         count(*) FILTER (WHERE status IN ('open','waiting') AND waiting_since IS NOT NULL)::int AS no_return,
         round((avg(extract(epoch FROM (closed_at-created_at))/60) FILTER (WHERE closed_at IS NOT NULL))::numeric,1) AS average_handling_minutes,
         round((avg(extract(epoch FROM (first_responded_at-created_at))/60) FILTER (WHERE first_responded_at IS NOT NULL))::numeric,1) AS average_first_response_minutes,
         CASE WHEN count(*)=0 THEN NULL
           ELSE round(100.0*count(*) FILTER (WHERE status='closed')/count(*),1) END AS resolution_rate,
         CASE WHEN count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND (first_responded_at IS NOT NULL OR first_response_due_at<=now())=true)=0 THEN NULL
           ELSE round(100.0*count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND first_responded_at IS NOT NULL AND first_responded_at<=first_response_due_at)
             / count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND (first_responded_at IS NOT NULL OR first_response_due_at<=now())),1) END AS first_sla_rate,
         CASE WHEN count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND (status='closed' OR resolution_due_at<=now()))=0 THEN NULL
           ELSE round(100.0*count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND status='closed' AND closed_at<=resolution_due_at)
             / count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND (status='closed' OR resolution_due_at<=now())),1) END AS resolution_sla_rate,
         (SELECT responses FROM satisfaction) AS nps_responses,
         (SELECT average FROM satisfaction) AS average_satisfaction,
         (SELECT promoters FROM satisfaction) AS promoters,
         (SELECT passives FROM satisfaction) AS passives,
         (SELECT detractors FROM satisfaction) AS detractors,
         CASE WHEN (SELECT responses FROM satisfaction)=0 THEN NULL
           ELSE round(100.0*((SELECT promoters FROM satisfaction)-(SELECT detractors FROM satisfaction))/(SELECT responses FROM satisfaction),1) END AS nps
       FROM period`,
      attendanceParams,
    ),
    pool.query(
      `WITH conversation_stats AS (
       SELECT assigned_department_id,count(*)::int AS total,
         count(*) FILTER (WHERE status IN ('open','waiting'))::int AS in_progress,
         count(*) FILTER (WHERE status='waiting')::int AS pending,
         count(*) FILTER (WHERE status IN ('open','waiting') AND ai_mode='assist' AND assigned_to IS NULL)::int AS awaiting_human,
         count(*) FILTER (WHERE status IN ('open','waiting') AND assigned_to IS NULL)::int AS without_assignee,
         count(*) FILTER (WHERE status='closed')::int AS closed,
         round((avg(extract(epoch FROM (closed_at-created_at))/60) FILTER (WHERE closed_at IS NOT NULL))::numeric,1) AS average_handling_minutes,
         CASE WHEN count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND (first_responded_at IS NOT NULL OR first_response_due_at<=now()))=0 THEN NULL
           ELSE round(100.0*count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND first_responded_at IS NOT NULL AND first_responded_at<=first_response_due_at)
             / count(*) FILTER (WHERE first_response_due_at IS NOT NULL AND (first_responded_at IS NOT NULL OR first_response_due_at<=now())),1) END AS first_sla_rate,
         CASE WHEN count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND (status='closed' OR resolution_due_at<=now()))=0 THEN NULL
           ELSE round(100.0*count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND status='closed' AND closed_at<=resolution_due_at)
             / count(*) FILTER (WHERE resolution_due_at IS NOT NULL AND (status='closed' OR resolution_due_at<=now())),1) END AS resolution_sla_rate
       FROM crm_conversations
       WHERE created_at >= $1::date AND created_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR assigned_department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(crm_conversations.assigned_to)))
         AND ($5='all' OR status=$5)
       GROUP BY assigned_department_id
        ), satisfaction AS (
       SELECT department_id,count(*)::int AS responses,avg(score)::numeric(8,1) AS average_satisfaction,
         count(*) FILTER (WHERE score>=9)::int AS promoters,
         count(*) FILTER (WHERE score<=6)::int AS detractors
       FROM crm_service_surveys s
       JOIN crm_conversations c ON c.id=s.conversation_id
       WHERE s.responded_at >= $1::date AND s.responded_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR c.assigned_department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
       GROUP BY department_id
         ), transfer_stats AS (
       SELECT t.department_id,count(*)::int AS transfers,
         count(*) FILTER (WHERE t.transfer_kind='contingency')::int AS contingency_transfers
       FROM crm_conversation_transfers t JOIN crm_conversations c ON c.id=t.conversation_id
       WHERE t.created_at >= $1::date AND t.created_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR t.department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
         AND ($5='all' OR c.status=$5)
       GROUP BY t.department_id
        ), callback_stats AS (
       SELECT t.department_id,
         count(*) FILTER (WHERE t.status='pending')::int AS callbacks,
         count(*) FILTER (WHERE t.status='pending' AND t.due_at<now())::int AS overdue_callbacks
       FROM crm_tasks t JOIN crm_conversations c ON c.id=t.conversation_id
       WHERE t.due_at >= $1::date AND t.due_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR t.department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
         AND ($5='all' OR c.status=$5)
       GROUP BY t.department_id
        ), department_keys AS (
          SELECT assigned_department_id AS department_id FROM conversation_stats
          UNION
          SELECT department_id FROM satisfaction
           UNION SELECT department_id FROM transfer_stats
           UNION SELECT department_id FROM callback_stats
        )
        SELECT coalesce(d.name,'Sem departamento') AS name,coalesce(c.total,0)::int AS total,
        coalesce(c.in_progress,0)::int AS in_progress,coalesce(c.pending,0)::int AS pending,
        coalesce(c.awaiting_human,0)::int AS awaiting_human,coalesce(c.without_assignee,0)::int AS without_assignee,
        coalesce(c.closed,0)::int AS closed,coalesce(t.transfers,0)::int AS transfers,
        coalesce(t.contingency_transfers,0)::int AS contingency_transfers,
        coalesce(cb.callbacks,0)::int AS callbacks,coalesce(cb.overdue_callbacks,0)::int AS overdue_callbacks,
       c.average_handling_minutes,
       s.average_satisfaction,
       CASE WHEN coalesce(s.responses,0)=0 THEN NULL
         ELSE round(100.0*(s.promoters-s.detractors)/s.responses,1) END AS nps
       ,coalesce(s.responses,0)::int AS survey_responses
        FROM department_keys k
        LEFT JOIN conversation_stats c ON c.assigned_department_id IS NOT DISTINCT FROM k.department_id
        LEFT JOIN satisfaction s ON s.department_id IS NOT DISTINCT FROM k.department_id
         LEFT JOIN transfer_stats t ON t.department_id IS NOT DISTINCT FROM k.department_id
         LEFT JOIN callback_stats cb ON cb.department_id IS NOT DISTINCT FROM k.department_id
        LEFT JOIN crm_departments d ON d.id=k.department_id
        ORDER BY total DESC`,
      attendanceParams,
    ),
    pool.query(
      `WITH first_human_response AS (
       SELECT DISTINCT ON (c.id) c.id AS conversation_id,u.id AS user_id,u.email,u.name,
           c.status,c.created_at,m.created_at AS responded_at,c.assigned_department_id
         FROM crm_messages m
         JOIN crm_conversations c ON c.evolution_instance_name=m.evolution_instance_name AND c.external_key=m.external_key
         JOIN users u ON lower(u.email)=lower(m.raw_data->>'actorEmail')
         WHERE m.direction='outbound' AND nullif(m.raw_data->>'actorEmail','') IS NOT NULL
           AND m.created_at >= $1::date AND m.created_at < ($2::date + interval '1 day')
           AND c.created_at >= $1::date AND c.created_at < ($2::date + interval '1 day')
           AND ($3::uuid IS NULL OR c.assigned_department_id=$3)
           AND ($4::int IS NULL OR u.id=$4)
           AND ($5='all' OR c.status=$5)
         ORDER BY c.id,m.created_at
       ), assumptions AS (
         SELECT to_assignee,count(DISTINCT conversation_id)::int AS total
         FROM crm_conversation_transfers
         WHERE transfer_kind='manual' AND reason='Atendimento assumido manualmente'
           AND created_at >= $1::date AND created_at < ($2::date + interval '1 day')
         GROUP BY to_assignee
       ), human_replies AS (
         SELECT u.id AS user_id,count(*)::int AS replies
         FROM crm_messages m
         JOIN crm_conversations c ON c.evolution_instance_name=m.evolution_instance_name AND c.external_key=m.external_key
         JOIN users u ON lower(u.email)=lower(m.raw_data->>'actorEmail')
         WHERE m.direction='outbound' AND nullif(m.raw_data->>'actorEmail','') IS NOT NULL
           AND m.created_at >= $1::date AND m.created_at < ($2::date + interval '1 day')
           AND ($3::uuid IS NULL OR c.assigned_department_id=$3)
           AND ($4::int IS NULL OR u.id=$4)
         GROUP BY u.id
       ), survey_by_seller AS (
         SELECT s.seller_name,count(*)::int AS responses,avg(s.score)::numeric AS average,
           count(*) FILTER (WHERE s.score>=9)::int AS promoters,count(*) FILTER (WHERE s.score<=6)::int AS detractors
         FROM crm_service_surveys s JOIN crm_conversations c ON c.id=s.conversation_id
         WHERE s.responded_at >= $1::date AND s.responded_at < ($2::date + interval '1 day')
           AND ($3::uuid IS NULL OR s.department_id=$3)
           AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.name)=lower(s.seller_name)))
           AND ($5='all' OR c.status=$5)
         GROUP BY s.seller_name
       )
       SELECT coalesce(r.name,r.email,'Atendente') AS name,r.email,count(*)::int AS total,
         coalesce(a.total,0)::int AS assumed,
         count(*) FILTER (WHERE r.status='closed')::int AS closed,
         count(*) FILTER (WHERE r.status IN ('open','waiting'))::int AS pending,
         coalesce(hr.replies,0)::int AS replies,
         round(avg(extract(epoch FROM (r.responded_at-r.created_at))/60)::numeric,1) AS average_response_minutes,
         s.average AS average_satisfaction,
         CASE WHEN coalesce(s.responses,0)=0 THEN NULL ELSE round(100.0*(s.promoters-s.detractors)/s.responses,1) END AS nps,
         coalesce(s.responses,0)::int AS survey_responses
       FROM first_human_response r
       LEFT JOIN assumptions a ON lower(a.to_assignee)=lower(r.email)
       LEFT JOIN human_replies hr ON hr.user_id=r.user_id
       LEFT JOIN survey_by_seller s ON lower(s.seller_name)=lower(r.name)
       GROUP BY r.user_id,r.name,r.email,a.total,hr.replies,s.average,s.responses,s.promoters,s.detractors
       ORDER BY total DESC`,
      attendanceParams,
    ),
    pool.query(
      `WITH first_sales AS (
         SELECT contact_id,min(order_date) AS first_sale
         FROM production_orders WHERE organization_id=$1 AND contact_id IS NOT NULL
           AND lower(coalesce(channel,'')) NOT LIKE '%entre unidade%'
         GROUP BY contact_id
       ), orders AS (
         SELECT po.order_number,po.order_date AS sale_date,
           coalesce(nullif(trim(po.seller_name),''),'Sem vendedor') AS seller,
           CASE WHEN lower(coalesce(po.channel,'')) LIKE '%atac%' THEN 'Atacado'
                WHEN lower(coalesce(po.channel,'')) LIKE '%varej%' THEN 'Varejo'
                ELSE coalesce(nullif(trim(po.channel),''),'Nao classificado') END AS sector,
           CASE
             WHEN upper(trim(coalesce(po.channel,''))) IN ('VARE','VAREJO','VAREXT','VCORP') OR lower(coalesce(po.channel,'')) LIKE '%varej%' THEN 'VARE'
             WHEN upper(trim(coalesce(po.channel,''))) LIKE '%ATF%' OR lower(coalesce(po.channel,'')) LIKE '%atac%' THEN 'ATF'
             WHEN upper(trim(coalesce(po.channel,''))) LIKE '%ATR%' OR lower(coalesce(po.channel,'')) LIKE '%represent%' THEN 'ATR'
             WHEN lower(coalesce(po.channel,'')) LIKE '%sucata%' OR upper(trim(coalesce(po.channel,''))) LIKE 'INT%' THEN 'INT SUCATA'
             ELSE 'OUTROS'
           END AS rank_group,
           coalesce(po.contact_id,po.id) AS customer_key,
           CASE WHEN po.raw_data->>'amount' ~ '^-?[0-9]+([.,][0-9]+)?$'
             THEN replace(po.raw_data->>'amount',',','.')::numeric ELSE NULL END AS amount,
           CASE WHEN po.raw_data->>'weight' ~ '^-?[0-9]+([.,][0-9]+)?$'
             THEN replace(po.raw_data->>'weight',',','.')::numeric ELSE NULL END AS weight,
           fs.first_sale
         FROM production_orders po
         LEFT JOIN first_sales fs ON fs.contact_id=po.contact_id
         WHERE po.organization_id=$1 AND lower(coalesce(po.channel,'')) NOT LIKE '%entre unidade%'
       ), scoped AS (
         SELECT *,sale_date >= $4::date AS is_current
         FROM orders
         WHERE sale_date BETWEEN $2::date AND $3::date
           AND ($5='' OR lower(sector)=lower($5))
           AND ($6='' OR lower(seller)=lower($6))
           AND ($7::boolean OR lower(seller) IN (lower($8),lower($9)))
       )
       SELECT 'total' AS kind,NULL::text AS label,NULL::text AS month,
         coalesce(sum(amount) FILTER (WHERE is_current),0)::numeric(14,2) AS revenue,
         count(DISTINCT order_number) FILTER (WHERE is_current)::int AS orders,
         coalesce(sum(amount) FILTER (WHERE NOT is_current),0)::numeric(14,2) AS previous_revenue,
         count(*) FILTER (WHERE is_current AND amount IS NOT NULL)::int AS imported_lines,
         count(*) FILTER (WHERE NOT is_current AND amount IS NOT NULL)::int AS previous_imported_lines,
         coalesce(sum(weight) FILTER (WHERE is_current),0)::numeric(14,3) AS weight,
         count(DISTINCT customer_key) FILTER (WHERE is_current)::int AS active_customers,
         count(DISTINCT customer_key) FILTER (WHERE is_current AND first_sale BETWEEN $4::date AND $3::date)::int AS new_customers,
         NULL::text AS sector_name
       FROM scoped
       UNION ALL
       SELECT 'sector',sector,NULL,coalesce(sum(amount) FILTER (WHERE is_current),0)::numeric(14,2),
         count(DISTINCT order_number) FILTER (WHERE is_current)::int,
         coalesce(sum(amount) FILTER (WHERE NOT is_current),0)::numeric(14,2),
         count(*) FILTER (WHERE is_current AND amount IS NOT NULL)::int,
         count(*) FILTER (WHERE NOT is_current AND amount IS NOT NULL)::int,
         coalesce(sum(weight) FILTER (WHERE is_current),0)::numeric(14,3),
         count(DISTINCT customer_key) FILTER (WHERE is_current)::int,
         count(DISTINCT customer_key) FILTER (WHERE is_current AND first_sale BETWEEN $4::date AND $3::date)::int,
         sector
       FROM scoped GROUP BY sector
       UNION ALL
       SELECT 'seller',seller,NULL,coalesce(sum(amount) FILTER (WHERE is_current),0)::numeric(14,2),
         count(DISTINCT order_number) FILTER (WHERE is_current)::int,
         coalesce(sum(amount) FILTER (WHERE NOT is_current),0)::numeric(14,2),
         count(*) FILTER (WHERE is_current AND amount IS NOT NULL)::int,
         count(*) FILTER (WHERE NOT is_current AND amount IS NOT NULL)::int,
         coalesce(sum(weight) FILTER (WHERE is_current),0)::numeric(14,3),
         count(DISTINCT customer_key) FILTER (WHERE is_current)::int,
         count(DISTINCT customer_key) FILTER (WHERE is_current AND first_sale BETWEEN $4::date AND $3::date)::int,
         rank_group
       FROM scoped GROUP BY seller,rank_group
       UNION ALL
       SELECT 'month',NULL,to_char(date_trunc('month',sale_date),'YYYY-MM'),
         coalesce(sum(amount),0)::numeric(14,2),count(DISTINCT order_number)::int,0::numeric,0::int,0::int,
         coalesce(sum(weight),0)::numeric(14,3),count(DISTINCT customer_key)::int,
         count(DISTINCT customer_key) FILTER (WHERE first_sale BETWEEN $4::date AND $3::date)::int,NULL::text
       FROM scoped WHERE is_current GROUP BY date_trunc('month',sale_date)`,
      [
        organization.id,
        previousStart,
        filters.endDate,
        filters.startDate,
        canSeeTeam ? filters.sector ?? "" : "",
        canSeeTeam ? filters.seller ?? "" : "",
        canSeeTeam,
        actor.name ?? "",
        actor.email ?? "",
      ],
    ),
    pool.query(
      `SELECT scope_type AS "scopeType",scope_key AS "scopeKey",
         sum(amount * (
           (least((month+interval '1 month')::date,$3::date+1)-greatest(month,$2::date))::numeric
           / ((month+interval '1 month')::date-month)
         ))::numeric(14,2) AS amount
       FROM crm_sales_targets
       WHERE organization_id=$1
         AND month BETWEEN date_trunc('month',$2::date)::date AND date_trunc('month',$3::date)::date
        AND ($4::int IS NULL OR scope_type='general' OR (scope_type='seller' AND lower(scope_key)=lower($5)))
       GROUP BY scope_type,scope_key`,
      [organization.id, filters.startDate, filters.endDate, canSeeTeam ? null : actor.id, actor.name ?? actor.email ?? ""],
    ),
    canSeeTeam
      ? pool.query("SELECT id,name FROM crm_departments WHERE active=true ORDER BY name")
      : Promise.resolve({ rows: [] }),
    canSeeTeam
      ? pool.query("SELECT id,coalesce(name,email) AS name FROM users WHERE active=true ORDER BY name")
      : Promise.resolve({ rows: [] }),
    pool.query(
      `SELECT count(*)::int AS total,count(*) FILTER (WHERE t.transfer_kind='contingency')::int AS contingency,
         count(*) FILTER (WHERE t.reason='Atendimento assumido manualmente')::int AS assumed
       FROM crm_conversation_transfers t
       JOIN crm_conversations c ON c.id=t.conversation_id
       WHERE t.created_at >= $1::date AND t.created_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR t.department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
         AND ($5='all' OR c.status=$5)`,
      attendanceParams,
    ),
    pool.query(
      `SELECT count(*) FILTER (WHERE t.status='pending')::int AS scheduled,
         count(*) FILTER (WHERE t.status='pending' AND t.due_at<now())::int AS overdue,
         count(*) FILTER (WHERE t.status='completed')::int AS completed
       FROM crm_tasks t JOIN crm_conversations c ON c.id=t.conversation_id
       WHERE t.due_at >= $1::date AND t.due_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR t.department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.email)=lower(c.assigned_to)))
         AND ($5='all' OR c.status=$5)`,
      attendanceParams,
    ),
    pool.query("SELECT max(completed_at) AS updated_at FROM spreadsheet_runs WHERE organization_id=$1 AND status='completed'", [organization.id]),
    pool.query(
      `SELECT count(*) FILTER (WHERE r.status IN ('sent','delivered','read','responded','failed'))::int AS dispatched,
         count(*) FILTER (WHERE r.status IN ('sent','delivered','read','responded'))::int AS sent,
         count(*) FILTER (WHERE r.status IN ('delivered','read','responded'))::int AS delivered,
         count(*) FILTER (WHERE r.status='responded')::int AS responded
       FROM crm_lifecycle_automation_runs r
       JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
       JOIN crm_conversations c ON c.id=r.conversation_id
       WHERE t.kind='nps' AND r.created_at >= $1::date AND r.created_at < ($2::date + interval '1 day')
         AND ($3::uuid IS NULL OR r.department_id=$3)
         AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM users uf WHERE uf.id=$4 AND lower(uf.name)=lower(r.seller_name)))
         AND ($5='all' OR c.status=$5)`,
      attendanceParams,
    ),
    pool.query(`${npsResponsesCte} SELECT count(*) FILTER (WHERE surveyType IN ('nps','manual_nps'))::int AS responses,
      avg(score) FILTER (WHERE surveyType IN ('nps','manual_nps'))::numeric(8,2) AS average,
      count(*) FILTER (WHERE surveyType IN ('nps','manual_nps') AND score>=9)::int AS promoters,
      count(*) FILTER (WHERE surveyType IN ('nps','manual_nps') AND score BETWEEN 7 AND 8)::int AS passives,
      count(*) FILTER (WHERE surveyType IN ('nps','manual_nps') AND score<=6)::int AS detractors,
      count(*) FILTER (WHERE needs_contact)::int AS alerts,
      CASE WHEN count(*) FILTER (WHERE surveyType IN ('nps','manual_nps'))=0 THEN NULL
        ELSE round(100.0*(count(*) FILTER (WHERE surveyType IN ('nps','manual_nps') AND score>=9)-count(*) FILTER (WHERE surveyType IN ('nps','manual_nps') AND score<=6))/count(*) FILTER (WHERE surveyType IN ('nps','manual_nps')),1) END AS nps
      FROM nps_responses WHERE ${npsWhere}`, npsFilters),
    pool.query(`${npsResponsesCte} SELECT id,"surveyType","surveyLabel",score,comment,responded_at AS "respondedAt","contactName",phone,department,collaborator,"conversationId"
      FROM nps_responses WHERE needs_contact AND ${npsWhere} ORDER BY responded_at DESC LIMIT 200`, npsFilters),
  ]);

  const salesRows = sales.rows as Array<{ kind: string; label: string | null; month: string | null; sector_name: string | null; revenue: string | number; orders: number; previous_revenue?: string | number; imported_lines?: number; previous_imported_lines?: number; weight?: string | number; active_customers?: number; new_customers?: number }>;
  const total = salesRows.find(row => row.kind === "total");
  const bySector = salesRows.filter(row => row.kind === "sector").map(row => ({
    name: row.label ?? "Não classificado", revenue: asMoney(row.revenue), orders: row.orders,
    weight: asMoney(row.weight), averagePricePerKg: asMoney(row.weight) > 0 ? asMoney(row.revenue) / asMoney(row.weight) : null,
    averageOrder: row.orders > 0 ? asMoney(row.revenue) / row.orders : null,
    activeCustomers: Number(row.active_customers ?? 0), newCustomers: Number(row.new_customers ?? 0),
  }));
  const bySeller = salesRows.filter(row => row.kind === "seller").map(row => ({
    name: row.label ?? "Sem vendedor", revenue: asMoney(row.revenue), orders: row.orders,
    weight: asMoney(row.weight), averageOrder: row.orders > 0 ? asMoney(row.revenue) / row.orders : null,
    activeCustomers: Number(row.active_customers ?? 0), newCustomers: Number(row.new_customers ?? 0),
    sector: row.sector_name ?? "OUTROS", sectorCode: row.sector_name ?? "OUTROS", previousRevenue: asMoney(row.previous_revenue),
    revenueChange: asMoney(row.previous_revenue) > 0 ? (asMoney(row.revenue) - asMoney(row.previous_revenue)) / asMoney(row.previous_revenue) * 100 : null,
  }));
  const trend = salesRows.filter(row => row.kind === "month").map(row => ({
    month: row.month ?? "", revenue: asMoney(row.revenue), orders: row.orders, weight: asMoney(row.weight),
  })).sort((a, b) => a.month.localeCompare(b.month));
  const targetRows = targets.rows as Array<{ scopeType: string; scopeKey: string; amount: string | number }>;
  const generalTarget = asMoney(targetRows.find(row => row.scopeType === "general")?.amount);
  const sellerTargets = new Map(targetRows.filter(row => row.scopeType === "seller").map(row => [row.scopeKey.toLocaleLowerCase(), asMoney(row.amount)]));
  const sectorTargets = new Map(targetRows.filter(row => row.scopeType === "sector").map(row => [row.scopeKey.toLocaleLowerCase(), asMoney(row.amount)]));
  const sellerCategoryCounts = new Map<string, number>();
  for (const row of bySeller) sellerCategoryCounts.set(row.name.toLocaleLowerCase(), (sellerCategoryCounts.get(row.name.toLocaleLowerCase()) ?? 0) + 1);
  const ranking = bySeller.map(row => {
    const categoryTargetUnavailable = (sellerCategoryCounts.get(row.name.toLocaleLowerCase()) ?? 0) > 1;
    const target = categoryTargetUnavailable ? 0 : sellerTargets.get(row.name.toLocaleLowerCase()) ?? 0;
    return { ...row, target, categoryTargetUnavailable, attainment: target > 0 ? row.revenue / target * 100 : null };
  }).sort((a, b) => a.attainment == null ? (b.attainment == null ? b.revenue - a.revenue : 1) : b.attainment == null ? -1 : b.attainment - a.attainment || b.revenue - a.revenue);
  const summaryRow = summary.rows[0] as {
    total: number;
    in_progress: number;
    closed: number;
    pending: number;
    awaiting_human: number;
    without_assignee: number;
    no_return: number;
    average_handling_minutes: NumericValue;
    average_first_response_minutes: NumericValue;
    resolution_rate: NumericValue;
    first_sla_rate: NumericValue;
    resolution_sla_rate: NumericValue;
    nps_responses: number;
    average_satisfaction: NumericValue;
    promoters: number;
    passives: number;
    detractors: number;
    nps: NumericValue;
  };

  return {
    period: { startDate: filters.startDate, endDate: filters.endDate },
    attendance: {
      summary: summaryRow,
      transferCount: Number(transfers.rows[0]?.total ?? 0),
      contingencyTransferCount: Number(transfers.rows[0]?.contingency ?? 0),
      humanAssumedCount: Number(transfers.rows[0]?.assumed ?? 0),
      humanActivityAvailable: attendants.rows.length > 0 || Number(transfers.rows[0]?.assumed ?? 0) > 0,
      satisfactionDispatch: {
        dispatched: Number(surveyDispatches.rows[0]?.dispatched ?? 0),
        sent: Number(surveyDispatches.rows[0]?.sent ?? 0),
        delivered: Number(surveyDispatches.rows[0]?.delivered ?? 0),
        responded: Number(surveyDispatches.rows[0]?.responded ?? 0),
        responseRate: Number(surveyDispatches.rows[0]?.delivered ?? 0) > 0
          ? Number(surveyDispatches.rows[0]?.responded ?? 0) / Number(surveyDispatches.rows[0]?.delivered ?? 0) * 100
          : null,
      },
      callbacks: {
        scheduled: Number(callbackMetrics.rows[0]?.scheduled ?? 0),
        overdue: Number(callbackMetrics.rows[0]?.overdue ?? 0),
        completed: Number(callbackMetrics.rows[0]?.completed ?? 0),
      },
      departments: departments.rows as DepartmentMetric[],
      attendants: attendants.rows as AttendantMetric[],
    },
    nps: {
      summary: npsSummary.rows[0],
      alerts: npsAlerts.rows,
    },
    sales: {
      revenue: asMoney(total?.revenue),
      dataAvailable: Number(total?.imported_lines ?? 0) > 0,
      importedLines: Number(total?.imported_lines ?? 0),
      weight: asMoney(total?.weight),
      averagePricePerKg: asMoney(total?.weight) > 0 ? asMoney(total?.revenue) / asMoney(total?.weight) : null,
      activeCustomers: Number(total?.active_customers ?? 0),
      newCustomers: Number(total?.new_customers ?? 0),
      marginAvailable: false,
      cancellationsAvailable: false,
      lastUpdatedAt: dataFreshness.rows[0]?.updated_at ?? null,
      previousRevenue: asMoney(total?.previous_revenue),
      previousDataAvailable: Number(total?.previous_imported_lines ?? 0) > 0,
      revenueChange: Number(total?.previous_imported_lines ?? 0) > 0
        ? (asMoney(total?.previous_revenue) > 0 ? (asMoney(total?.revenue) - asMoney(total?.previous_revenue)) / asMoney(total?.previous_revenue) * 100 : null)
        : null,
      orders: total?.orders ?? 0,
      averageOrder: total?.orders ? asMoney(total?.revenue) / total.orders : 0,
      target: generalTarget,
      attainment: generalTarget > 0 ? asMoney(total?.revenue) / generalTarget * 100 : null,
      bySector: bySector.map(row => {
        const target = sectorTargets.get(row.name.toLocaleLowerCase()) ?? 0;
        return { ...row, target, attainment: target > 0 ? row.revenue / target * 100 : null };
      }),
      bySeller,
      trend,
      ranking,
    },
    options: {
      departments: departmentOptions.rows as Array<{ id: string; name: string }>,
      users: userOptions.rows as Array<{ id: number; name: string }>,
    },
  };
}

export async function listSalesTargets(month?: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const organization = await getDefaultOrganization();
  const [targets, history] = await Promise.all([
    pool.query(
      `SELECT id,month,scope_type AS "scopeType",scope_key AS "scopeKey",amount,
              updated_at AS "updatedAt",u.name AS "updatedBy"
       FROM crm_sales_targets t LEFT JOIN users u ON u.id=t.updated_by
       WHERE t.organization_id=$1 AND ($2::date IS NULL OR t.month=$2::date)
       ORDER BY month DESC,scope_type,scope_key`,
      [organization.id, month ? `${month}-01` : null],
    ),
    pool.query(
      `SELECT h.id,h.target_id AS "targetId",t.month,t.scope_type AS "scopeType",
              t.scope_key AS "scopeKey",h.before_amount AS "beforeAmount",
              h.after_amount AS "afterAmount",h.created_at AS "createdAt",
              coalesce(u.name,u.email,'Usuário removido') AS "changedBy"
       FROM crm_sales_target_history h
       JOIN crm_sales_targets t ON t.id=h.target_id
       LEFT JOIN users u ON u.id=h.changed_by
       WHERE t.organization_id=$1 AND ($2::date IS NULL OR t.month=$2::date)
       ORDER BY h.created_at DESC LIMIT 300`,
      [organization.id, month ? `${month}-01` : null],
    ),
  ]);
  return {
    targets: targets.rows as TargetRecord[],
    history: history.rows as TargetHistoryRecord[],
  };
}

export async function saveSalesTarget(input: {
  month: string;
  scopeType: "general" | "sector" | "seller";
  scopeKey?: string;
  amount: number;
}, actorId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const organization = await getDefaultOrganization();
  const key = input.scopeType === "general" ? "" : (input.scopeKey ?? "").trim();
  if (input.scopeType !== "general" && !key) throw new Error("Informe o setor ou vendedor da meta.");
  const month = `${input.month}-01`;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = (await client.query(
      `SELECT id,amount FROM crm_sales_targets
       WHERE organization_id=$1 AND month=$2::date AND scope_type=$3 AND scope_key=$4 FOR UPDATE`,
      [organization.id, month, input.scopeType, key],
    )).rows[0];
    const saved = (await client.query(
      `INSERT INTO crm_sales_targets
         (organization_id,month,scope_type,scope_key,amount,created_by,updated_by)
       VALUES($1,$2::date,$3,$4,$5,$6,$6)
       ON CONFLICT(organization_id,month,scope_type,scope_key)
       DO UPDATE SET amount=excluded.amount,updated_by=excluded.updated_by,updated_at=now()
       RETURNING id,month,scope_type AS "scopeType",scope_key AS "scopeKey",amount`,
      [organization.id, month, input.scopeType, key, input.amount, actorId],
    )).rows[0];
    await client.query(
      `INSERT INTO crm_sales_target_history(target_id,changed_by,before_amount,after_amount)
       VALUES($1,$2,$3,$4)`,
      [saved.id, actorId, existing?.amount ?? null, input.amount],
    );
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
