import type { Pool, PoolClient } from "pg";

export const AUTOMATION_STATES = [
  "ai_active", "human_active", "waiting_followup", "automation_paused", "blocked", "finished",
] as const;
export type AutomationState = typeof AUTOMATION_STATES[number];

export type EvolutionMessageIdentity = {
  origin: "client" | "human" | "ai" | "bot" | "internal" | "unknown";
  conversationKind: "individual" | "group" | "broadcast" | "channel" | "status" | "unknown";
  remoteJid: string;
  sourceMessageId: string;
};

export function evaluateAutomationAuthorization(input: {
  identity: EvolutionMessageIdentity; state: string; authorized: boolean; aiMode: string;
  conversationType: string; status: string; instanceMatches: boolean; hasStableMessageId: boolean;
  currentVersion?: number; expectedVersion?: number;
}) {
  let reason = "authorized";
  if (input.identity.origin !== "client") reason = `origin_${input.identity.origin}`;
  else if (input.identity.conversationKind !== "individual") reason = `conversation_${input.identity.conversationKind}`;
  else if (input.conversationType !== "individual") reason = "not_individual_crm_conversation";
  else if (!input.authorized || input.state !== "ai_active" || input.aiMode !== "assist") reason = `automation_${input.state}`;
  else if (input.status === "closed") reason = "conversation_finished";
  else if (!input.instanceMatches) reason = "instance_mismatch";
  else if (!input.hasStableMessageId) reason = "missing_or_mismatched_event_id";
  else if (input.expectedVersion !== undefined && input.currentVersion !== input.expectedVersion) reason = "automation_version_changed";
  return { allowed: reason === "authorized", reason };
}
export function classifyEvolutionMessage(payload: any, knownOrigin?: string | null): EvolutionMessageIdentity {
  const data = payload?.data ?? payload ?? {};
  const remoteJid = String(data?.key?.remoteJid ?? data?.remoteJid ?? data?.sender ?? "").trim().toLowerCase();
  const id = String(data?.key?.id ?? data?.messageId ?? data?.id ?? "").trim();
  let conversationKind: EvolutionMessageIdentity["conversationKind"] = "unknown";
  if (remoteJid === "status@broadcast") conversationKind = "status";
  else if (remoteJid.endsWith("@g.us")) conversationKind = "group";
  else if (remoteJid.endsWith("@broadcast")) conversationKind = "broadcast";
  else if (remoteJid.endsWith("@newsletter")) conversationKind = "channel";
  else if (remoteJid.endsWith("@s.whatsapp.net") || remoteJid.endsWith("@c.us")) conversationKind = "individual";
  const fromMe = data?.key?.fromMe;
  const origin = knownOrigin === "ai-agent" ? "ai"
    : knownOrigin === "bot" ? "bot"
    : knownOrigin === "crm" ? "human"
      : data?.source === "internal" ? "internal"
        : fromMe === false ? "client"
          : fromMe === true ? "unknown" : "unknown";
  return { origin, conversationKind, remoteJid, sourceMessageId: id };
}
export async function recordAIAuthorization(
  db: Pick<Pool, "query"> | Pick<PoolClient, "query">,
  input: { conversationId?: string | null; messageId?: string | null; instanceName?: string | null; origin: string; state?: string | null; responsible?: string | null; decision: "allowed" | "blocked" | "canceled" | "sent" | "duplicate" | "failed"; reason: string; outcome?: string | null },
) {
  await db.query(
    `INSERT INTO crm_ai_authorization_audit(conversation_id,message_id,instance_name,origin,automation_state,responsible,decision,reason,outcome)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [input.conversationId ?? null, input.messageId ?? null, input.instanceName ?? null, input.origin,
      input.state ?? null, input.responsible ?? null, input.decision, input.reason, input.outcome ?? null],
  );
}

export async function setConversationAutomationState(
  pool: Pool,
  conversationId: string,
  state: AutomationState,
  actor: { email?: string | null; id?: number | null },
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = (await client.query(
      `SELECT c.id,c.evolution_instance_name,c.automation_state,c.automation_authorized,c.assigned_to,
         c.conversation_type,c.evolution_owner_user_id,
         EXISTS(SELECT 1 FROM crm_opportunities o WHERE o.conversation_id=c.id) AS has_opportunity,
         EXISTS(SELECT 1 FROM contacts ct WHERE regexp_replace(coalesce(ct.phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g')) AS has_commercial_contact,
         EXISTS(SELECT 1 FROM crm_ai_profile_assignments x JOIN crm_ai_agents a ON a.id=x.agent_id
           WHERE x.user_id=c.evolution_owner_user_id AND x.enabled=true AND a.enabled=true
             AND a.status='published' AND a.agent_type='triage' AND a.activation->>'newMessage'='true') AS has_active_assigned_agent
       FROM crm_conversations c WHERE c.id=$1 FOR UPDATE`, [conversationId],
    )).rows[0];
    if (!current) throw new Error("Conversa não encontrada");
    if (state === "ai_active") {
      if (current.conversation_type !== "individual") throw new Error("Somente conversas individuais podem receber automação.");
      if (!current.has_opportunity && !current.has_commercial_contact) throw new Error("Vincule a conversa a um contato cadastrado no CRM antes de autorizar a IA.");
      if (!current.has_active_assigned_agent) throw new Error("Não há agente publicado e habilitado atribuído ao perfil dono desta conversa.");
    }
    const authorize = state === "ai_active";
    await client.query(
      `UPDATE crm_conversations SET automation_state=$2::text,automation_authorized=$3,
       ai_mode=CASE WHEN $2::text='ai_active' THEN 'assist' ELSE 'manual' END,
       status=CASE WHEN $2::text='ai_active' THEN 'open' ELSE status END,
       closed_at=CASE WHEN $2::text='ai_active' THEN NULL ELSE closed_at END,
       waiting_since=CASE WHEN $2::text='ai_active' THEN NULL ELSE waiting_since END,
       assigned_to=CASE WHEN $2::text='human_active' THEN coalesce($4::text,assigned_to) ELSE assigned_to END,
       automation_version=automation_version+1,automation_updated_at=now() WHERE id=$1`,
      [conversationId, state, authorize, actor.email ?? null],
    );
    await recordAIAuthorization(client, {
      conversationId, instanceName: current.evolution_instance_name, origin: "user_control",
      state, responsible: actor.email ?? current.assigned_to ?? null,
      decision: "allowed", reason: `Estado alterado explicitamente por ${actor.email ?? actor.id ?? "operador"}`,
      outcome: state,
    });
    await client.query("COMMIT");
    return { conversationId, automationState: state, automationAuthorized: authorize };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function authorizeAutomationMessage(
  pool: Pool,
  input: { conversationId: string; instanceName: string; sourceMessageId: string; identity: EvolutionMessageIdentity },
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const c = (await client.query(
      `SELECT id,automation_state,automation_authorized,automation_version,ai_mode,status,
         conversation_type,evolution_owner_user_id,assigned_to,evolution_instance_name,external_key
       FROM crm_conversations WHERE id=$1 FOR UPDATE`, [input.conversationId],
    )).rows[0];
    const decision = c ? evaluateAutomationAuthorization({
      identity: input.identity, state: c.automation_state, authorized: c.automation_authorized,
      aiMode: c.ai_mode, conversationType: c.conversation_type, status: c.status,
      instanceMatches: c.evolution_instance_name === input.instanceName,
      hasStableMessageId: Boolean(input.sourceMessageId && input.sourceMessageId === input.identity.sourceMessageId),
    }) : { allowed: false, reason: "conversation_missing" };
    const { allowed, reason } = decision;
    await recordAIAuthorization(client, {
      conversationId: input.conversationId, messageId: input.sourceMessageId,
      instanceName: input.instanceName, origin: input.identity.origin,
      state: c?.automation_state ?? null, responsible: c?.assigned_to ?? null,
      decision: allowed ? "allowed" : "blocked", reason,
    });
    await client.query("COMMIT");
    return { allowed, reason, state: c?.automation_state ?? null, version: Number(c?.automation_version ?? 0) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function reserveAIMessageRun(pool: Pool, input: {
  conversationId: string; instanceName: string; sourceMessageId: string; expectedVersion: number;
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const c = (await client.query(
      `SELECT automation_state,automation_authorized,automation_version,ai_mode,status,conversation_type,
         evolution_instance_name,assigned_to
       FROM crm_conversations WHERE id=$1 FOR UPDATE`, [input.conversationId],
    )).rows[0];
    const allowed = Boolean(c && c.automation_authorized && c.automation_state === "ai_active"
      && c.ai_mode === "assist" && c.status !== "closed" && c.conversation_type === "individual"
      && c.evolution_instance_name === input.instanceName && Number(c.automation_version) === input.expectedVersion);
    if (!allowed) {
      await recordAIAuthorization(client, {
        conversationId: input.conversationId, messageId: input.sourceMessageId, instanceName: input.instanceName,
        origin: "client", state: c?.automation_state ?? null, responsible: c?.assigned_to ?? null,
        decision: "canceled", reason: "authorization_changed_before_processing",
      });
      await client.query("COMMIT");
      return { reserved: false, reason: "authorization_changed_before_processing" };
    }
    const inserted = await client.query(
      `INSERT INTO crm_ai_message_runs(conversation_id,instance_name,source_message_id,state_version)
       VALUES($1,$2,$3,$4) ON CONFLICT(instance_name,source_message_id) DO NOTHING RETURNING id`,
      [input.conversationId, input.instanceName, input.sourceMessageId, input.expectedVersion],
    );
    if (!inserted.rows[0]) {
      await recordAIAuthorization(client, {
        conversationId: input.conversationId, messageId: input.sourceMessageId, instanceName: input.instanceName,
        origin: "client", state: c.automation_state, responsible: c.assigned_to ?? null,
        decision: "duplicate", reason: "message_already_reserved",
      });
      await client.query("COMMIT");
      return { reserved: false, reason: "duplicate" };
    }
    await client.query("COMMIT");
    return { reserved: true, runId: inserted.rows[0].id };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function sendAIReplyIfAuthorized<T>(pool: Pool, input: {
  conversationId: string; instanceName: string; sourceMessageId: string; expectedVersion: number;
  runId: number; sendAndPersist: (client: PoolClient) => Promise<T>;
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const c = (await client.query(
      `SELECT automation_state,automation_authorized,automation_version,ai_mode,status,conversation_type,
         evolution_instance_name,assigned_to
       FROM crm_conversations WHERE id=$1 FOR UPDATE`, [input.conversationId],
    )).rows[0];
    const run = (await client.query(
      `SELECT status,state_version FROM crm_ai_message_runs WHERE id=$1 AND conversation_id=$2 FOR UPDATE`,
      [input.runId, input.conversationId],
    )).rows[0];
    const allowed = Boolean(c && run?.status === "processing" && c.automation_authorized
      && c.automation_state === "ai_active" && c.ai_mode === "assist" && c.status !== "closed"
      && c.conversation_type === "individual" && c.evolution_instance_name === input.instanceName
      && Number(c.automation_version) === input.expectedVersion
      && Number(run.state_version) === input.expectedVersion);
    if (!allowed) {
      await client.query(
        `UPDATE crm_ai_message_runs SET status='canceled',reason='conversation_state_changed',updated_at=now() WHERE id=$1`,
        [input.runId],
      );
      await recordAIAuthorization(client, {
        conversationId: input.conversationId, messageId: input.sourceMessageId, instanceName: input.instanceName,
        origin: "ai", state: c?.automation_state ?? null, responsible: c?.assigned_to ?? null,
        decision: "canceled", reason: "conversation_state_changed_before_send",
      });
      await client.query("COMMIT");
      return { sent: false, reason: "conversation_state_changed" };
    }
    const value = await input.sendAndPersist(client);
    await client.query(
      `UPDATE crm_ai_message_runs SET status='sent',updated_at=now() WHERE id=$1`, [input.runId],
    );
    await recordAIAuthorization(client, {
      conversationId: input.conversationId, messageId: input.sourceMessageId, instanceName: input.instanceName,
      origin: "ai", state: c.automation_state, responsible: c.assigned_to ?? null,
      decision: "sent", reason: "authorized_at_send_boundary",
    });
    await client.query("COMMIT");
    return { sent: true, value };
  } catch (error) {
    await client.query("ROLLBACK");
    await pool.query(
      `UPDATE crm_ai_message_runs SET status='failed',reason='evolution_send_failed',updated_at=now()
       WHERE id=$1 AND status='processing'`, [input.runId],
    ).catch(() => undefined);
    await recordAIAuthorization(pool, {
      conversationId: input.conversationId, messageId: input.sourceMessageId, instanceName: input.instanceName,
      origin: "ai", state: null, responsible: null,
      decision: "failed", reason: "evolution_send_failed", outcome: "send_rejected_or_unknown",
    }).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function finishAIMessageRun(pool: Pool, runId: number, status: "canceled" | "failed", reason: string) {
  const run = (await pool.query(
    `SELECT r.conversation_id,r.instance_name,r.source_message_id,c.automation_state,c.assigned_to
     FROM crm_ai_message_runs r LEFT JOIN crm_conversations c ON c.id=r.conversation_id WHERE r.id=$1`, [runId],
  )).rows[0];
  await pool.query(
    `UPDATE crm_ai_message_runs SET status=$2,reason=$3,updated_at=now() WHERE id=$1 AND status='processing'`,
    [runId, status, reason],
  );
  if (run) await recordAIAuthorization(pool, {
    conversationId: run.conversation_id, messageId: run.source_message_id,
    instanceName: run.instance_name, origin: "ai", state: run.automation_state,
    responsible: run.assigned_to, decision: status, reason, outcome: status,
  });
}

export async function automationSafetyMetrics(pool: Pool) {
  const result = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM crm_ai_message_runs WHERE status='sent' AND created_at>now()-interval '24 hours') AS processed,
       (SELECT count(*)::int FROM crm_ai_authorization_audit WHERE decision='blocked' AND origin='client' AND reason LIKE 'automation_human_active%' AND created_at>now()-interval '24 hours') AS blockedByHuman,
       (SELECT count(*)::int FROM crm_ai_authorization_audit WHERE decision='blocked' AND reason LIKE '%group%' AND created_at>now()-interval '24 hours') AS ignoredGroups,
       (SELECT count(*)::int FROM crm_ai_authorization_audit WHERE decision='blocked' AND ((reason LIKE 'automation_%' AND reason<>'automation_human_active') OR reason IN ('conversation_missing','not_individual_crm_conversation','conversation_unknown','conversation_broadcast','conversation_channel','conversation_status') OR reason LIKE 'ineligible_unknown%') AND created_at>now()-interval '24 hours') AS outsideOperation,
       (SELECT count(*)::int FROM crm_ai_authorization_audit WHERE decision='duplicate' AND created_at>now()-interval '24 hours') AS duplicateAttempts,
       (SELECT count(*)::int FROM crm_ai_authorization_audit WHERE decision='canceled' AND created_at>now()-interval '24 hours') AS canceled,
       (SELECT count(*)::int FROM crm_conversations WHERE automation_state='automation_paused') AS pausedConversations`,
  );
  return result.rows[0];
}
