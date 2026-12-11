import { getDefaultOrganization, getPool } from "./db";
import { evolutionApi } from "./evolution";
import { log } from "./_core/logger";

export type LifecycleAutomationKind = "nps" | "delivery_confirmation";
type LifecycleTemplateRecord = {
  id: string;
  kind: LifecycleAutomationKind;
  name: string;
  purpose: string;
  triggerType: string;
  message: string;
  active: boolean;
  variables: string[];
  updatedAt: Date | string;
};
type LifecycleRunRecord = {
  id: string;
  kind: LifecycleAutomationKind;
  name: string;
  sourceType: string;
  sourceId: string;
  recipient: string | null;
  status: string;
  errorMessage: string | null;
  responseKind: string | null;
  responseText: string | null;
  createdAt: Date | string;
  sentAt: Date | string | null;
  deliveredAt: Date | string | null;
  readAt: Date | string | null;
  respondedAt: Date | string | null;
  contactName: string | null;
  department: string;
};
type LifecycleSurveyRecord = {
  id: string;
  score: number;
  comment: string | null;
  sellerName: string | null;
  respondedAt: Date | string;
  contactName: string | null;
  department: string | null;
};
type LifecycleDeliveryRecord = {
  id: string;
  orderId: string;
  responseType: string;
  issueStatus: string;
  details: string | null;
  sellerName: string | null;
  respondedAt: Date | string | null;
  createdAt: Date | string;
  contactName: string | null;
  orderNumber: string | null;
  department: string;
};

type NpsReply = { kind: "nps"; score: number; comment: string };
type DeliveryReply = {
  kind: "delivery";
  responseType: "confirmed" | "divergence" | "missing" | "delivery_problem";
  details: string;
};

export function parseLifecycleReply(kind: LifecycleAutomationKind, text: string): NpsReply | DeliveryReply | null {
  const value = text.trim();
  if (kind === "nps") {
    const match = value.match(/^(10|[0-9])(?!\d)(?:\s*(?:[-â€“â€”:;]\s*|[,.]\s+|\s+)(.*))?$/);
    if (!match) return null;
    return { kind: "nps", score: Number(match[1]), comment: (match[2] ?? "").trim() };
  }
  const choices: Array<[RegExp, DeliveryReply["responseType"]]> = [
    [/^\s*(?:1\b|recebi tudo corretamente|tudo certo)(?:\s*[-â€“â€”:,.]\s*|\s+)?(.*)$/i, "confirmed"],
    [/^\s*(?:2\b|recebi,?\s*mas houve diverg[eÃª]ncia|diverg[eÃª]ncia)(?:\s*[-â€“â€”:,.]\s*|\s+)?(.*)$/i, "divergence"],
    [/^\s*(?:3\b|faltou (?:algum )?produto|faltou (?:um )?volume)(?:\s*[-â€“â€”:,.]\s*|\s+)?(.*)$/i, "missing"],
    [/^\s*(?:4\b|houve (?:outro )?problema|problema com a entrega)(?:\s*[-â€“â€”:,.]\s*|\s+)?(.*)$/i, "delivery_problem"],
  ];
  for (const [pattern, responseType] of choices) {
    const match = value.match(pattern);
    if (match) return { kind: "delivery", responseType, details: (match[1] ?? "").trim() };
  }
  return null;
}

function messageId(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const root = result as Record<string, any>;
  const id = root.key?.id ?? root.data?.key?.id ?? root.message?.key?.id;
  return typeof id === "string" && id ? id : null;
}

function renderTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{([a-z]+)\}/gi, (placeholder, key: string) => values[key.toLowerCase()] ?? placeholder);
}

async function dispatchLifecycleAutomation(
  kind: LifecycleAutomationKind,
  sourceType: "opportunity" | "order",
  sourceId: string,
  eventId: string,
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();
  const template = (await pool.query(
    `SELECT id,message FROM crm_lifecycle_automation_templates
     WHERE organization_id=$1 AND kind=$2 AND active=true`,
    [organization.id, kind],
  )).rows[0];
  if (!template) return { dispatched: false, reason: "template_inactive" };

  const contextQuery = sourceType === "opportunity"
    ? `SELECT o.id,o.contact_id,o.owner_name AS seller_name,o.conversation_id,
         c.evolution_instance_name,c.external_key,c.phone,c.display_name,
         c.assigned_department_id AS department_id,ct.display_name AS contact_name
       FROM crm_opportunities o
       LEFT JOIN crm_conversations c ON c.id=o.conversation_id
       LEFT JOIN contacts ct ON ct.id=o.contact_id
       WHERE o.id=$1`
    : `SELECT o.id,o.external_number,op.contact_id,op.owner_name AS seller_name,op.conversation_id,
         c.evolution_instance_name,c.external_key,c.phone,c.display_name,
         c.assigned_department_id AS department_id,ct.display_name AS contact_name
       FROM crm_orders o
       LEFT JOIN crm_opportunities op ON op.id=o.opportunity_id
       LEFT JOIN crm_conversations c ON c.id=op.conversation_id
       LEFT JOIN contacts ct ON ct.id=op.contact_id
       WHERE o.id=$1`;
  const context = (await pool.query(contextQuery, [sourceId])).rows[0];
  if (!context) throw new Error(`${sourceType === "order" ? "Pedido" : "Oportunidade"} nÃ£o encontrada.`);

  const run = (await pool.query(
    `INSERT INTO crm_lifecycle_automation_runs
       (template_id,event_id,source_type,source_id,conversation_id,order_id,contact_id,
        seller_name,department_id,evolution_instance_name,external_key,recipient,message,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'queued')
     ON CONFLICT(template_id,event_id) DO NOTHING
     RETURNING id,message`,
    [
      template.id,
      eventId,
      sourceType,
      sourceId,
      context.conversation_id ?? null,
      sourceType === "order" ? sourceId : null,
      context.contact_id ?? null,
      context.seller_name ?? null,
      context.department_id ?? null,
      context.evolution_instance_name ?? null,
      context.external_key ?? null,
      context.phone ?? null,
      renderTemplate(template.message, {
        nome: context.contact_name || context.display_name || context.phone || "cliente",
        pedido: sourceType === "order" ? String(context.external_number || context.id) : "",
        vendedor: context.seller_name || "equipe Grupo ABR",
      }),
    ],
  )).rows[0];
  if (!run) return { dispatched: false, duplicate: true };

  if (kind === "nps") {
    await pool.query(
      `INSERT INTO crm_service_surveys(run_id,conversation_id,contact_id,seller_name,department_id)
       VALUES($1,$2,$3,$4,$5)`,
      [run.id, context.conversation_id ?? null, context.contact_id ?? null, context.seller_name ?? null, context.department_id ?? null],
    );
  } else {
    await pool.query(
      `INSERT INTO crm_delivery_confirmations(run_id,order_id,conversation_id,contact_id,seller_name,department_id)
       VALUES($1,$2,$3,$4,$5,$6)`,
      [run.id, sourceId, context.conversation_id ?? null, context.contact_id ?? null, context.seller_name ?? null, context.department_id ?? null],
    );
  }

  if (!context.conversation_id || !context.evolution_instance_name || !context.phone) {
    const reason = "NÃ£o hÃ¡ conversa vinculada com instÃ¢ncia e telefone para envio.";
    await pool.query(
      "UPDATE crm_lifecycle_automation_runs SET status='failed',error_message=$2 WHERE id=$1",
      [run.id, reason],
    );
    log("warn", "lifecycle_automation.not_delivered", { runId: run.id, kind, sourceId, reason });
    return { dispatched: false, reason };
  }

  try {
    const sent = await evolutionApi.sendText(
      context.evolution_instance_name,
      String(context.phone).replace(/\D/g, ""),
      run.message,
    );
    const externalMessageId = messageId(sent);
    await pool.query(
      `UPDATE crm_lifecycle_automation_runs
       SET status='sent',external_message_id=$2,sent_at=now(),error_message=NULL WHERE id=$1`,
      [run.id, externalMessageId],
    );
    await pool.query(
      `INSERT INTO crm_messages(evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type)
       VALUES($1,$2,$3,'outbound',$4,$5,'text')
       ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`,
      [
        context.evolution_instance_name,
        externalMessageId ?? `automation-${run.id}`,
        context.external_key,
        run.message,
        JSON.stringify({ source: "lifecycle-automation", runId: run.id }),
      ],
    );
    await pool.query(
      `UPDATE crm_conversations
       SET last_message_at=now(),last_message_text=$2,first_responded_at=coalesce(first_responded_at,now()),waiting_since=NULL
       WHERE id=$1`,
      [context.conversation_id, run.message],
    );
    return { dispatched: true, runId: run.id };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Falha no envio pela Evolution.";
    await pool.query(
      "UPDATE crm_lifecycle_automation_runs SET status='failed',error_message=$2 WHERE id=$1",
      [run.id, reason],
    );
    log("error", "lifecycle_automation.send_failed", { runId: run.id, kind, sourceId, error });
    return { dispatched: false, runId: run.id, reason };
  }
}

export function dispatchNpsForOpportunity(opportunityId: string, eventId: string) {
  return dispatchLifecycleAutomation("nps", "opportunity", opportunityId, eventId);
}

export function dispatchDeliveryConfirmation(orderId: string, eventId: string) {
  return dispatchLifecycleAutomation("delivery_confirmation", "order", orderId, eventId);
}

export async function updateLifecycleMessageStatus(payload: any) {
  const event = String(payload?.event ?? payload?.type ?? "").toUpperCase();
  if (!event.includes("MESSAGES_UPDATE")) return { handled: false, updated: 0 };
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();
  const data = payload?.data ?? payload;
  const updates = Array.isArray(data) ? data : [data];
  const instanceName = String(payload?.instance ?? data?.instance ?? "").trim();
  let updated = 0;
  for (const item of updates) {
    const externalId = item?.key?.id ?? item?.data?.key?.id ?? item?.id;
    const rawStatus = item?.update?.status ?? item?.status ?? item?.data?.update?.status;
    const status = String(rawStatus ?? "").toUpperCase();
    const next = ["2", "DELIVERY_ACK", "DELIVERED"].includes(status)
      ? "delivered"
      : ["3", "4", "READ", "READ_ACK", "PLAYED"].includes(status)
        ? "read"
        : null;
    if (!externalId || !next) continue;
    const result = await pool.query(
      `UPDATE crm_lifecycle_automation_runs
       SET status=$3,
           delivered_at=CASE WHEN $3 IN ('delivered','read') THEN coalesce(delivered_at,now()) ELSE delivered_at END,
           read_at=CASE WHEN $3='read' THEN coalesce(read_at,now()) ELSE read_at END
       WHERE evolution_instance_name=$1 AND external_message_id=$2 AND status IN ('sent','delivered')
       RETURNING id`,
      [instanceName, String(externalId), next],
    );
    updated += result.rowCount ?? 0;
  }
  return { handled: true, updated };
}

function deliveryResponseKind(text: string): DeliveryReply["responseType"] | null {
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^\s*1\b/.test(normalized) || /recebi tudo corretamente|tudo certo/.test(normalized)) return "confirmed";
  if (/^\s*2\b/.test(normalized) || /divergencia/.test(normalized)) return "divergence";
  if (/^\s*3\b/.test(normalized) || /faltou (?:algum )?produto|faltou (?:um )?volume/.test(normalized)) return "missing";
  if (/^\s*4\b/.test(normalized) || /problema.*entrega|problema com a entrega/.test(normalized)) return "delivery_problem";
  return null;
}

export async function recordLifecycleReply(conversationId: string, text: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();

  const awaitingDetails = (await pool.query(
    `SELECT d.run_id AS "runId"
     FROM crm_delivery_confirmations d
     JOIN crm_lifecycle_automation_runs r ON r.id=d.run_id
     WHERE d.conversation_id=$1 AND d.issue_status='awaiting_details'
     ORDER BY r.created_at DESC LIMIT 1`,
    [conversationId],
  )).rows[0];
  if (awaitingDetails) {
    await pool.query(
      `UPDATE crm_delivery_confirmations
       SET details=$2,issue_status='open',responded_at=now()
       WHERE run_id=$1`,
      [awaitingDetails.runId, text.trim().slice(0, 4000)],
    );
    await pool.query(
      `UPDATE crm_lifecycle_automation_runs
       SET status='responded',response_text=$2,responded_at=now()
       WHERE id=$1`,
      [awaitingDetails.runId, text.trim().slice(0, 4000)],
    );
    return { handled: true, kind: "delivery_details" as const };
  }

  const pendingNps = (await pool.query(
    `SELECT r.id AS "runId"
     FROM crm_lifecycle_automation_runs r
     JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
     JOIN crm_service_surveys s ON s.run_id=r.id
     WHERE r.conversation_id=$1 AND t.kind='nps' AND s.score IS NULL
       AND r.status IN ('sent','delivered','read')
     ORDER BY r.created_at DESC LIMIT 1`,
    [conversationId],
  )).rows[0];
  if (pendingNps) {
    const parsed = parseLifecycleReply("nps", text);
    if (!parsed || parsed.kind !== "nps") return { handled: false };
    await pool.query(
      `UPDATE crm_service_surveys SET score=$2,comment=$3,responded_at=now() WHERE run_id=$1`,
      [pendingNps.runId, parsed.score, parsed.comment || null],
    );
    await pool.query(
      `UPDATE crm_lifecycle_automation_runs
       SET status='responded',response_kind='nps',response_text=$2,responded_at=now()
       WHERE id=$1`,
      [pendingNps.runId, text.trim().slice(0, 4000)],
    );
    return { handled: true, kind: "nps" as const };
  }

  const pendingDelivery = (await pool.query(
    `SELECT r.id AS "runId",o.external_number AS "orderNumber"
     FROM crm_lifecycle_automation_runs r
     JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
     JOIN crm_delivery_confirmations d ON d.run_id=r.id
     LEFT JOIN crm_orders o ON o.id=r.order_id
     WHERE r.conversation_id=$1 AND t.kind='delivery_confirmation'
       AND d.response_type='pending' AND r.status IN ('sent','delivered','read')
     ORDER BY r.created_at DESC LIMIT 1`,
    [conversationId],
  )).rows[0];
  if (!pendingDelivery) return { handled: false };
  const parsed = parseLifecycleReply("delivery_confirmation", text);
  if (!parsed || parsed.kind !== "delivery") return { handled: false };
  const issueStatus = parsed.responseType === "confirmed"
    ? "not_applicable"
    : parsed.details ? "open" : "awaiting_details";
  await pool.query(
    `UPDATE crm_delivery_confirmations
     SET response_type=$2,issue_status=$3,details=$4,responded_at=now()
     WHERE run_id=$1`,
    [pendingDelivery.runId, parsed.responseType, issueStatus, parsed.details || null],
  );
  await pool.query(
    `UPDATE crm_lifecycle_automation_runs
     SET status='responded',response_kind=$2,response_text=$3,responded_at=now()
     WHERE id=$1`,
    [pendingDelivery.runId, parsed.responseType, text.trim().slice(0, 4000)],
  );
  return {
    handled: true,
    kind: "delivery" as const,
    responseType: parsed.responseType,
    runId: pendingDelivery.runId,
    orderNumber: pendingDelivery.orderNumber,
    askForDetails: issueStatus === "awaiting_details",
  };
}

export async function sendDeliveryDetailsPrompt(conversationId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();
  const conversation = (await pool.query(
    `SELECT evolution_instance_name,external_key,phone
     FROM crm_conversations WHERE id=$1`,
    [conversationId],
  )).rows[0];
  if (!conversation?.evolution_instance_name || !conversation.phone) {
    throw new Error("NÃ£o foi possÃ­vel solicitar detalhes: conversa sem instÃ¢ncia ou telefone.");
  }
  const text = "Sentimos muito pela divergÃªncia. Por favor, descreva o que aconteceu para registrarmos a ocorrÃªncia e encaminharmos Ã  equipe responsÃ¡vel.";
  const result = await evolutionApi.sendText(
    conversation.evolution_instance_name,
    String(conversation.phone).replace(/\D/g, ""),
    text,
  );
  const id = messageId(result) ?? `delivery-details-${Date.now()}`;
  await pool.query(
    `INSERT INTO crm_messages(evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type)
     VALUES($1,$2,$3,'outbound',$4,$5,'text')
     ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`,
    [conversation.evolution_instance_name, id, conversation.external_key, text, JSON.stringify({ source: "lifecycle-automation" })],
  );
  await pool.query(
    `UPDATE crm_conversations
     SET last_message_at=now(),last_message_text=$2,waiting_since=NULL
     WHERE id=$1`,
    [conversationId, text],
  );
}

export async function lifecycleAutomationSnapshot() {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();
  const [templates, runs, surveys, deliveries, summary] = await Promise.all([
    pool.query(
      `SELECT id,kind,name,purpose,trigger_type AS "triggerType",message,active,variables,
              updated_at AS "updatedAt"
       FROM crm_lifecycle_automation_templates WHERE organization_id=$1 ORDER BY kind`,
      [organization.id],
    ),
    pool.query(
      `SELECT r.id,t.kind,t.name,r.source_type AS "sourceType",r.source_id AS "sourceId",
              r.recipient,r.status,r.error_message AS "errorMessage",r.response_kind AS "responseKind",
              r.response_text AS "responseText",r.created_at AS "createdAt",r.sent_at AS "sentAt",
              r.delivered_at AS "deliveredAt",r.read_at AS "readAt",r.responded_at AS "respondedAt",
              coalesce(ct.display_name,c.display_name,r.recipient) AS "contactName",
              coalesce(d.name,'Sem setor') AS department
       FROM crm_lifecycle_automation_runs r
       JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
       LEFT JOIN crm_conversations c ON c.id=r.conversation_id
       LEFT JOIN contacts ct ON ct.id=r.contact_id
       LEFT JOIN crm_departments d ON d.id=r.department_id
       WHERE t.organization_id=$1 ORDER BY r.created_at DESC LIMIT 300`,
      [organization.id],
    ),
    pool.query(
      `SELECT s.id,s.score,s.comment,s.seller_name AS "sellerName",s.responded_at AS "respondedAt",
              c.display_name AS "contactName",d.name AS department
       FROM crm_service_surveys s
       JOIN crm_lifecycle_automation_runs r ON r.id=s.run_id
       JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
       LEFT JOIN crm_conversations c ON c.id=s.conversation_id
       LEFT JOIN crm_departments d ON d.id=s.department_id
       WHERE t.organization_id=$1 AND s.score IS NOT NULL
       ORDER BY s.responded_at DESC LIMIT 300`,
      [organization.id],
    ),
    pool.query(
      `SELECT d.id,d.order_id AS "orderId",d.response_type AS "responseType",
              d.issue_status AS "issueStatus",d.details,d.seller_name AS "sellerName",
              d.responded_at AS "respondedAt",d.created_at AS "createdAt",
              c.display_name AS "contactName",o.external_number AS "orderNumber",
              coalesce(dep.name,'Sem setor') AS department
       FROM crm_delivery_confirmations d
       JOIN crm_lifecycle_automation_runs r ON r.id=d.run_id
       JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
       LEFT JOIN crm_conversations c ON c.id=d.conversation_id
       LEFT JOIN crm_orders o ON o.id=d.order_id
       LEFT JOIN crm_departments dep ON dep.id=d.department_id
       WHERE t.organization_id=$1 ORDER BY d.created_at DESC LIMIT 300`,
      [organization.id],
    ),
    pool.query(
      `WITH results AS (
         SELECT count(*) FILTER (WHERE t.kind='nps' AND r.status IN ('sent','delivered','read','responded'))::int AS "npsSent",
           count(s.score)::int AS "npsAnswered",avg(s.score)::numeric(8,2) AS "averageScore",
           count(*) FILTER (WHERE s.score >= 9)::int AS promoters,
           count(*) FILTER (WHERE s.score BETWEEN 7 AND 8)::int AS passives,
           count(*) FILTER (WHERE s.score <= 6)::int AS detractors,
           count(*) FILTER (WHERE t.kind='delivery_confirmation' AND r.status IN ('sent','delivered','read','responded'))::int AS "deliverySent",
           count(d.id) FILTER (WHERE d.response_type='confirmed')::int AS "deliveryConfirmed",
           count(d.id) FILTER (WHERE d.response_type IN ('divergence','missing','delivery_problem'))::int AS "deliveryIssues"
         FROM crm_lifecycle_automation_runs r
         JOIN crm_lifecycle_automation_templates t ON t.id=r.template_id
         LEFT JOIN crm_service_surveys s ON s.run_id=r.id
         LEFT JOIN crm_delivery_confirmations d ON d.run_id=r.id
         WHERE t.organization_id=$1
       )
       SELECT *,CASE WHEN "npsAnswered"=0 THEN 0
         ELSE round(100.0*(promoters-detractors)/"npsAnswered",1) END AS nps,
         CASE WHEN "npsSent"=0 THEN 0 ELSE round(100.0*"npsAnswered"/"npsSent",1) END AS "npsResponseRate",
         CASE WHEN "deliverySent"=0 THEN 0 ELSE round(100.0*("deliveryConfirmed"+"deliveryIssues")/"deliverySent",1) END AS "deliveryResponseRate"
       FROM results`,
      [organization.id],
    ),
  ]);
  return {
    templates: templates.rows as LifecycleTemplateRecord[],
    runs: runs.rows as LifecycleRunRecord[],
    surveys: surveys.rows as LifecycleSurveyRecord[],
    deliveries: deliveries.rows as LifecycleDeliveryRecord[],
    summary: summary.rows[0] as {
      npsSent: number;
      npsAnswered: number;
      averageScore: number | string | null;
      promoters: number;
      passives: number;
      detractors: number;
      deliverySent: number;
      deliveryConfirmed: number;
      deliveryIssues: number;
      nps: number | string;
      npsResponseRate: number | string;
      deliveryResponseRate: number | string;
    },
  };
}

export async function saveLifecycleTemplate(input: {
  kind: LifecycleAutomationKind;
  name: string;
  purpose: string;
  message: string;
  active: boolean;
}, actorId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel");
  const organization = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previous = (await client.query(
      `SELECT id,kind,name,purpose,trigger_type AS "triggerType",message,active,variables
       FROM crm_lifecycle_automation_templates WHERE organization_id=$1 AND kind=$2 FOR UPDATE`,
      [organization.id, input.kind],
    )).rows[0];
    const saved = (await client.query(
      `INSERT INTO crm_lifecycle_automation_templates
         (organization_id,kind,name,purpose,trigger_type,message,active,updated_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(organization_id,kind) DO UPDATE SET
         name=excluded.name,purpose=excluded.purpose,message=excluded.message,
         active=excluded.active,updated_by=excluded.updated_by,updated_at=now()
       RETURNING id,kind,name,purpose,trigger_type AS "triggerType",message,active,variables,
                 updated_at AS "updatedAt"`,
      [
        organization.id,
        input.kind,
        input.name.trim(),
        input.purpose.trim(),
        input.kind === "nps" ? "after_sales_closed" : "order_delivered",
        input.message.trim(),
        input.active,
        actorId,
      ],
    )).rows[0];
    await client.query(
      `INSERT INTO crm_lifecycle_automation_template_history(template_id,changed_by,before_state,after_state)
       VALUES($1,$2,$3::jsonb,$4::jsonb)`,
      [saved.id, actorId, JSON.stringify(previous ?? {}), JSON.stringify(saved)],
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

export async function resolveDeliveryOccurrence(id: string, actorId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const organization = await getDefaultOrganization();
  const hasSacFlow = Boolean((await pool.query(
    `SELECT 1 FROM crm_bot_flows WHERE organization_id=$1 AND status='published' AND trigger_type='sac_resolution' LIMIT 1`,
    [organization.id],
  )).rows[0]);
  const result = await pool.query(
    `UPDATE crm_delivery_confirmations d
     SET issue_status=CASE WHEN $3::boolean THEN 'awaiting_customer' ELSE 'resolved' END,
         resolved_by=$2,resolved_at=CASE WHEN $3::boolean THEN NULL ELSE now() END
     FROM crm_lifecycle_automation_runs r
     LEFT JOIN crm_orders o ON o.id=r.order_id
     WHERE d.id=$1 AND d.run_id=r.id AND d.issue_status IN ('open','awaiting_details')
     RETURNING d.id,d.conversation_id AS "conversationId",d.run_id AS "runId",
       coalesce(o.external_number,d.id::text) AS protocol,
       (d.issue_status='awaiting_customer') AS "awaitingCustomer"`,
    [id, actorId, hasSacFlow],
  );
  if (!result.rows[0]) throw new Error("Ocorrência não encontrada ou já resolvida.");
  return result.rows[0];
}
