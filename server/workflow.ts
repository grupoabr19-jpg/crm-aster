import { getPool } from "./db";
import { cityKey } from "./territorySync";
import { recordAIAuthorization } from "./aiAuthorization";
import { executeConversationBotTrigger } from "./aiStudio";
import { log } from "./_core/logger";

type Actor = { id?: number; email?: string | null; role?: string | null };
export const canManageAll = (actor: Actor) => actor.role === "admin" || actor.role === "supervisor";

export async function recordUserPresence(userId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  await pool.query("UPDATE users SET last_seen_at=now() WHERE id=$1 AND active=true", [userId]);
  return { recorded: true };
}

export async function getUserAvailability(userId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT availability_status AS status,last_seen_at AS "lastSeenAt" FROM users WHERE id=$1 AND active=true`,
    [userId],
  );
  if (!result.rows[0]) throw new Error("Usuário ativo não encontrado.");
  return result.rows[0];
}

export async function setUserAvailability(userId: number, status: "available" | "unavailable") {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `UPDATE users SET availability_status=$2 WHERE id=$1 AND active=true RETURNING availability_status AS status`,
    [userId, status],
  );
  if (!result.rows[0]) throw new Error("Usuário ativo não encontrado.");
  return result.rows[0];
}

export async function updateConversationStatus(id: string, status: "open" | "waiting" | "closed", actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT c.id,c.status,c.automation_state,c.evolution_instance_name,c.external_key,c.assigned_to,
         (EXISTS(SELECT 1 FROM crm_departments dep WHERE dep.id=c.assigned_department_id AND lower(dep.name) LIKE '%comercial%')
          AND (EXISTS(SELECT 1 FROM crm_messages m WHERE m.evolution_instance_name=c.evolution_instance_name AND m.external_key=c.external_key AND m.direction='outbound' AND nullif(m.raw_data->>'actorEmail','') IS NOT NULL)
            OR EXISTS(SELECT 1 FROM crm_opportunities o WHERE o.conversation_id=c.id))) AS has_commercial_interaction,
         (c.conversation_type='individual' AND (
           EXISTS(SELECT 1 FROM crm_opportunities o WHERE o.conversation_id=c.id) OR
           EXISTS(SELECT 1 FROM contacts ct WHERE regexp_replace(coalesce(ct.phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g'))
         ) AND EXISTS(SELECT 1 FROM crm_ai_profile_assignments x JOIN crm_ai_agents a ON a.id=x.agent_id
           WHERE x.user_id=c.evolution_owner_user_id AND x.enabled=true AND a.enabled=true AND a.status='published' AND a.agent_type='triage' AND a.activation->>'newMessage'='true')) AS can_reset_ai
       FROM crm_conversations c WHERE c.id=$1 AND ($2::boolean OR c.evolution_owner_user_id=$3::int OR EXISTS (
         SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
         WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$3::int
           AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
       )) FOR UPDATE OF c`,
      [id, canManageAll(actor), actor.id ?? null],
    );
    if (!current.rows[0]) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
    const row = current.rows[0];
    const resetAI = status === "closed" && row.automation_state !== "blocked" && row.can_reset_ai;
    const nextState = status === "closed"
      ? (resetAI ? "ai_active" : row.automation_state === "blocked" ? "blocked" : "automation_paused")
      : status === "waiting" && !["blocked", "finished", "waiting_followup"].includes(row.automation_state)
        ? "waiting_followup" : row.automation_state;
    const result = await client.query(
      `UPDATE crm_conversations SET status=$2::text,waiting_since=CASE WHEN $2::text='waiting' THEN now() ELSE NULL END,
         closed_at=CASE WHEN $2::text='closed' THEN now() ELSE NULL END,last_status_changed_at=now(),last_message_at=now(),
         automation_state=$3,automation_authorized=$4,ai_mode=CASE WHEN $4 THEN 'assist' ELSE 'manual' END,
         automation_version=automation_version+CASE WHEN automation_state IS DISTINCT FROM $3 OR automation_authorized IS DISTINCT FROM $4 THEN 1 ELSE 0 END,
         automation_updated_at=CASE WHEN automation_state IS DISTINCT FROM $3 OR automation_authorized IS DISTINCT FROM $4 THEN now() ELSE automation_updated_at END
         WHERE id=$1 RETURNING id,status,waiting_since,closed_at,automation_state,evolution_instance_name,assigned_to`,
      [id, status, nextState, Boolean(resetAI)],
    );
    if (status === "closed" || status === "waiting") await recordAIAuthorization(client, {
      conversationId: id, instanceName: result.rows[0].evolution_instance_name,
      origin: "user_control", state: result.rows[0].automation_state,
      responsible: actor.email ?? result.rows[0].assigned_to ?? null,
      decision: resetAI ? "allowed" : "blocked",
      reason: resetAI ? "conversation_finalized_automation_reset" : status === "closed" ? "conversation_finalized" : "conversation_waiting_followup",
      outcome: status,
    });
    await client.query("COMMIT");
    if (status === "closed" && row.status !== "closed") {
      const closedAt = result.rows[0].closed_at?.toISOString?.() ?? String(result.rows[0].closed_at ?? Date.now());
      const closeTrigger = row.has_commercial_interaction ? "commercial_service_closed" : "conversation_finalized";
      try { await executeConversationBotTrigger(id, closeTrigger, closedAt); }
      catch (error) { log("error", "bot.conversation_finalized_trigger_failed", { conversationId: id, error }); }
    }
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
export async function setConversationPriority(id: string, priority: "low" | "normal" | "high" | "urgent", actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const firstMinutes = { low: 60, normal: 30, high: 15, urgent: 5 }[priority];
  const resolutionHours = { low: 24, normal: 8, high: 4, urgent: 2 }[priority];
  const result = await pool.query(
    `UPDATE crm_conversations SET priority=$2,
       first_response_due_at=CASE WHEN first_responded_at IS NULL THEN now()+($5::text||' minutes')::interval ELSE first_response_due_at END,
       resolution_due_at=now()+($6::text||' hours')::interval
       WHERE id=$1 AND ($3::boolean OR evolution_owner_user_id=$4::int OR EXISTS (
         SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
         WHERE dm.department_id=crm_conversations.assigned_department_id AND dm.user_id=$4::int
           AND (crm_conversations.assigned_to IS NULL OR lower(crm_conversations.assigned_to)=lower(u.email))
       ))
     RETURNING id,priority,first_response_due_at,resolution_due_at`,
    [id, priority, canManageAll(actor), actor.id ?? null, firstMinutes, resolutionHours],
  );
  if (!result.rows[0]) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
  return result.rows[0];
}

export async function transferConversation(id: string, assignedTo: string, reason: string | undefined, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = (await client.query(
      `SELECT u.email,u.availability_status,u.last_seen_at,m.department_id FROM users u LEFT JOIN crm_department_members m ON m.user_id=u.id
       WHERE u.active=true AND lower(u.email)=lower($1) ORDER BY m.department_id NULLS LAST LIMIT 1`, [assignedTo])).rows[0];
    if (!target?.email) throw new Error("Operador de destino não encontrado.");
    const current = (await client.query(
       `SELECT c.assigned_to,ct.city,ct.state FROM crm_conversations c
        LEFT JOIN LATERAL (
          SELECT contact.city,contact.state FROM crm_opportunities o
          JOIN contacts contact ON contact.id=o.contact_id
          WHERE o.conversation_id=c.id ORDER BY o.updated_at DESC LIMIT 1
        ) ct ON true
        WHERE c.id=$1 AND ($2::boolean OR c.evolution_owner_user_id=$3::int OR EXISTS (
          SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
          WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$3::int
            AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
        )) FOR UPDATE OF c`,
       [id, canManageAll(actor), actor.id ?? null])).rows[0];
    if (!current) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
    const territorialSeller = current.city && current.state
      ? (await client.query(
          `SELECT r.seller_name FROM commercial_region_cities rc
           JOIN commercial_regions r ON r.id=rc.region_id
           WHERE r.active=true AND rc.coverage_type='current' AND rc.city_key=$1 AND rc.state=upper($2)
           ORDER BY r.name LIMIT 1`,
          [cityKey(String(current.city)), String(current.state)],
        )).rows[0]?.seller_name ?? null
      : null;
    const updated = (await client.query(
      `UPDATE crm_conversations SET assigned_to=$2,assigned_department_id=$3,transferred_at=now(),transfer_reason=$4,
         status='open',waiting_since=NULL,last_status_changed_at=now() WHERE id=$1
       RETURNING id,assigned_to,assigned_department_id,transferred_at,status`,
      [id, target.email, target.department_id ?? null, reason ?? null])).rows[0];
    await client.query(
      `INSERT INTO crm_conversation_transfers(conversation_id,from_assignee,to_assignee,department_id,reason,transferred_by,
         transfer_kind,territorial_assignee,availability_at_transfer,transfer_result)
       VALUES($1,$2,$3,$4,$5,$6,'manual',$7,$8,'assigned')`,
      [id, current.assigned_to, target.email, target.department_id ?? null, reason ?? null, actor.email ?? null, territorialSeller,
        target.availability_status === "available" && target.last_seen_at && new Date(target.last_seen_at).getTime() >= Date.now() - 120_000
          ? "available"
          : target.availability_status === "unavailable" ? "unavailable" : "offline"]);
    await client.query("COMMIT");
    try {
      await executeConversationBotTrigger(id, "conversation_assigned", `${id}:${updated.transferred_at || Date.now()}`, { assignedTo: target.email, departmentId: target.department_id ?? null });
    } catch { /* fluxo opcional não deve desfazer uma transferência já concluída */ }
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function scheduleConversationCallback(
  id: string,
  title: string,
  dueAt: Date,
  assignedTo: string | undefined,
  actor: Actor,
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) {
    throw new Error("O horário de retorno precisa ser futuro.");
  }
  const conversation = (await pool.query(
    `SELECT c.id,o.contact_id,o.id AS opportunity_id,c.assigned_department_id AS department_id,
       c.assigned_to AS handled_by,c.phone AS conversation_phone,c.last_message_text,
       ct.display_name AS contact_name,ct.phone AS contact_phone,ct.city,ct.state,ct.raw_data,
       (SELECT string_agg(recent.direction||': '||recent.body,E'\\n' ORDER BY recent.created_at)
        FROM (SELECT direction,body,created_at FROM crm_messages
          WHERE evolution_instance_name=c.evolution_instance_name AND external_key=c.external_key
            AND trim(coalesce(body,''))<>'' ORDER BY created_at DESC LIMIT 20) recent) AS conversation_summary
     FROM crm_conversations c
     LEFT JOIN LATERAL (
       SELECT id,contact_id FROM crm_opportunities
       WHERE conversation_id=c.id ORDER BY updated_at DESC LIMIT 1
     ) o ON true
     LEFT JOIN LATERAL (
       SELECT id,display_name,phone,city,state,raw_data FROM contacts
       WHERE id=o.contact_id OR regexp_replace(coalesce(phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g')
       ORDER BY CASE WHEN id=o.contact_id THEN 0 ELSE 1 END,updated_at DESC LIMIT 1
     ) ct ON true
     WHERE c.id=$1 AND ($2::boolean OR c.evolution_owner_user_id=$3::int OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$3::int
         AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
     ))`,
    [id, canManageAll(actor), actor.id ?? null],
  )).rows[0];
  if (!conversation) throw new Error("Conversa não encontrada ou sem permissão de acesso.");
  const region = conversation.city && conversation.state
    ? (await pool.query(
        `SELECT r.name,r.seller_name FROM commercial_region_cities rc
         JOIN commercial_regions r ON r.id=rc.region_id
         WHERE r.active=true AND rc.coverage_type='current' AND rc.city_key=$1 AND rc.state=upper($2)
         ORDER BY r.name LIMIT 1`,
        [cityKey(String(conversation.city)), String(conversation.state)],
      )).rows[0]
    : undefined;
  const territorialEmail = region?.seller_name
    ? (await pool.query(
        `SELECT email FROM users WHERE active=true AND lower(trim(name))=lower(trim($1)) LIMIT 1`,
        [region.seller_name],
      )).rows[0]?.email
    : null;
  if (assignedTo) {
    const target = (await pool.query(
      "SELECT email FROM users WHERE active=true AND lower(email)=lower($1) LIMIT 1",
      [assignedTo],
    )).rows[0];
    if (!target) throw new Error("O responsável informado não está ativo.");
  }
  return (await pool.query(
    `INSERT INTO crm_tasks(conversation_id,opportunity_id,contact_id,title,due_at,status,assigned_to,created_by,
       region_name,responsible_seller,handled_by,department_id,contact_phone,contact_city,business_reason,business_need,conversation_summary)
     VALUES($1,$2,$3,$4,$5,'pending',coalesce($6,$7,$8),$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING id,conversation_id AS "conversationId",title,due_at AS "dueAt",status,assigned_to AS "assignedTo",
       region_name AS "regionName",responsible_seller AS "responsibleSeller",handled_by AS "handledBy"`,
    [id, conversation.opportunity_id ?? null, conversation.contact_id ?? null, title.trim(), dueAt, assignedTo ?? null, territorialEmail ?? null, actor.email ?? null, actor.id ?? null,
      region?.name ?? null, region?.seller_name ?? null, conversation.handled_by ?? actor.email ?? null, conversation.department_id ?? null,
      conversation.contact_phone ?? conversation.conversation_phone ?? null, conversation.city ?? null, title.trim(), conversation.raw_data?.ai_need ?? null,
      conversation.conversation_summary ?? conversation.last_message_text ?? null],
  )).rows[0];
}

export async function listConversationCallbacks(id: string, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const access = (await pool.query(
    `SELECT 1 FROM crm_conversations c WHERE id=$1 AND ($2::boolean OR evolution_owner_user_id=$3::int OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$3::int
         AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
     ))`,
    [id, canManageAll(actor), actor.id ?? null],
  )).rows[0];
  if (!access) throw new Error("Conversa não encontrada ou sem permissão de acesso.");
  return (await pool.query(
    `SELECT id,title,due_at AS "dueAt",status,assigned_to AS "assignedTo"
     FROM crm_tasks WHERE conversation_id=$1 ORDER BY due_at NULLS LAST,created_at DESC LIMIT 50`,
    [id],
  )).rows;
}

export async function listCallbackQueue(actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  return (await pool.query(
    `SELECT t.id,t.conversation_id AS "conversationId",t.title,t.due_at AS "dueAt",t.status,
       t.assigned_to AS "assignedTo",t.region_name AS "regionName",t.responsible_seller AS "responsibleSeller",
       owner.name AS "assignedName",t.handled_by AS "handledBy",
       coalesce(ct.display_name,c.display_name,c.phone) AS "contactName",coalesce(t.contact_phone,c.phone) AS phone,
       d.name AS department_name
     FROM crm_tasks t JOIN crm_conversations c ON c.id=t.conversation_id
     LEFT JOIN crm_departments d ON d.id=t.department_id
     LEFT JOIN users owner ON lower(owner.email)=lower(t.assigned_to)
     LEFT JOIN contacts ct ON ct.id=t.contact_id
     WHERE t.status='pending' AND t.due_at IS NOT NULL
       AND ($1::boolean OR lower(t.assigned_to)=lower($2) OR c.evolution_owner_user_id=$3::int OR EXISTS (
         SELECT 1 FROM crm_department_members dm WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$3::int
       ))
     ORDER BY t.due_at ASC LIMIT 100`,
    [canManageAll(actor), actor.email ?? "", actor.id ?? null],
  )).rows.map((row: any) => {
    const dueTime = new Date(row.dueAt).getTime();
    return { ...row, overdue: dueTime < Date.now(), upcoming: dueTime >= Date.now() && dueTime <= Date.now() + 2 * 60 * 60 * 1000 };
  });
}

export async function completeConversationCallback(id: string, taskId: string, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `UPDATE crm_tasks t SET status='completed',completed_at=now(),completed_by=$5
     FROM crm_conversations c WHERE t.id=$2 AND t.conversation_id=c.id AND c.id=$1
       AND ($3::boolean OR c.evolution_owner_user_id=$4::int OR EXISTS (
         SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
         WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$4::int
           AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
       ))
     RETURNING t.id,t.status`,
    [id, taskId, canManageAll(actor), actor.id ?? null, actor.email ?? null],
  );
  if (!result.rows[0]) throw new Error("Retorno não encontrado ou sem permissão.");
  return result.rows[0];
}
