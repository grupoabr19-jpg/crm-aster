import { createHash } from "node:crypto";
import { getDefaultOrganization, getPool } from "./db";
import { evolutionApi } from "./evolution";
import { Engine } from "json-rules-engine";
import { recordAIAuthorization } from "./aiAuthorization";

export async function aiStudioSnapshot() {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const [agents, bases, bots, channels] = await Promise.all([
    pool.query(
      `SELECT a.id,a.name,a.agent_type AS "agentType",a.provider,a.model,a.objective,a.description,a.instructions,a.knowledge_context AS "knowledgeContext",a.temperature,a.enabled,a.identity,a.behavior,a.skills,a.conversation_flow AS "conversationFlow",a.activation,a.status,a.updated_at AS "updatedAt",COALESCE(json_agg(json_build_object('id',k.id,'name',k.name)) FILTER(WHERE k.id IS NOT NULL),'[]') AS "knowledgeBases" FROM crm_ai_agents a LEFT JOIN crm_ai_agent_knowledge ak ON ak.agent_id=a.id LEFT JOIN crm_ai_knowledge_bases k ON k.id=ak.knowledge_base_id WHERE a.organization_id=$1 OR a.organization_id IS NULL GROUP BY a.id ORDER BY a.enabled DESC,a.name`,
      [organization.id]
    ),
    pool.query(
      `SELECT b.id,b.name,b.description,b.active,b.updated_at AS "updatedAt",COALESCE(json_agg(json_build_object('id',s.id,'sourceType',s.source_type,'title',s.title,'sourceUrl',s.source_url,'status',s.status,'createdAt',s.created_at)) FILTER(WHERE s.id IS NOT NULL),'[]') AS sources FROM crm_ai_knowledge_bases b LEFT JOIN crm_ai_knowledge_sources s ON s.knowledge_base_id=b.id WHERE b.organization_id=$1 GROUP BY b.id ORDER BY b.active DESC,b.name`,
      [organization.id]
    ),
    pool.query(
      `SELECT b.id,b.name,b.description,b.trigger_type AS "triggerType",b.trigger_config AS "triggerConfig",b.channel_id AS "channelId",c.name AS "channelName",b.nodes,b.edges,b.status,b.version,b.published_at AS "publishedAt",b.updated_at AS "updatedAt" FROM crm_bot_flows b LEFT JOIN crm_service_channels c ON c.id=b.channel_id WHERE b.organization_id=$1 ORDER BY b.updated_at DESC`,
      [organization.id]
    ),
    pool.query(
      `SELECT id,name,channel_type AS "channelType",status FROM crm_service_channels WHERE organization_id=$1 AND active=true ORDER BY name`,
      [organization.id]
    ),
  ]);
  return {
    agents: agents.rows,
    knowledgeBases: bases.rows,
    bots: bots.rows,
    channels: channels.rows,
  };
}

export async function saveStudioAgent(input: any) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const id = input.id || null;
  const client = await pool.connect();
  try {
  await client.query("BEGIN");
  const collision = await client.query(
    `SELECT id FROM crm_ai_agents WHERE organization_id=$1 AND lower(name)=lower($2) AND ($3::uuid IS NULL OR id<>$3::uuid) LIMIT 1`,
    [organization.id, String(input.name || "").trim(), id],
  );
  if (collision.rows[0]) throw new Error("JÃ¡ existe um agente com esse nome nesta organizaÃ§Ã£o. Escolha outro nome.");
  const result = await client.query(
    `INSERT INTO crm_ai_agents(id,organization_id,name,agent_type,provider,model,objective,description,instructions,knowledge_context,temperature,enabled,identity,behavior,skills,conversation_flow,activation,status) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT(id) DO UPDATE SET name=excluded.name,agent_type=excluded.agent_type,provider=excluded.provider,model=excluded.model,objective=excluded.objective,description=excluded.description,instructions=excluded.instructions,knowledge_context=excluded.knowledge_context,temperature=excluded.temperature,enabled=excluded.enabled,identity=excluded.identity,behavior=excluded.behavior,skills=excluded.skills,conversation_flow=excluded.conversation_flow,activation=excluded.activation,status=excluded.status,updated_at=now() RETURNING id,name,status`,
    [
      id,
      organization.id,
      input.name,
      input.agentType || "triage",
      input.provider || "Groq",
      input.model || "openai/gpt-oss-20b",
      input.objective || "",
      String(input.description ?? ""),
      input.instructions || "",
      input.knowledgeContext || "",
      Number(input.temperature ?? 0.1),
      input.enabled !== false,
      JSON.stringify(input.identity || {}),
      JSON.stringify(input.behavior || {}),
      JSON.stringify(input.skills || []),
      JSON.stringify(input.conversationFlow || []),
      JSON.stringify(input.activation || {}),
      input.status || "draft",
    ]
  );
  const agent = result.rows[0];
  await client.query(`DELETE FROM crm_ai_agent_knowledge WHERE agent_id=$1`, [
    agent.id,
  ]);
  for (const baseId of Array.isArray(input.knowledgeBaseIds)
    ? input.knowledgeBaseIds
    : [])
    await client.query(
      `INSERT INTO crm_ai_agent_knowledge(agent_id,knowledge_base_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,
      [agent.id, baseId]
    );
  await client.query("COMMIT");
  return agent;
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (error?.code === "23505" && String(error?.constraint || "").includes("name"))
      throw new Error("JÃ¡ existe um agente com esse nome nesta organizaÃ§Ã£o. Escolha outro nome.");
    throw error;
  } finally {
    client.release();
  }
}
export async function deleteStudioAgent(id: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  return {
    deleted: Boolean(
      (
        await pool.query(`DELETE FROM crm_ai_agents WHERE id=$1 RETURNING id`, [
          id,
        ])
      ).rows[0]
    ),
  };
}

export async function saveKnowledgeBase(input: any) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  return (
    await pool.query(
      `INSERT INTO crm_ai_knowledge_bases(id,organization_id,name,description,active) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,active=excluded.active,updated_at=now() RETURNING id,name`,
      [
        input.id || null,
        organization.id,
        input.name,
        input.description || null,
        input.active !== false,
      ]
    )
  ).rows[0];
}
export async function addKnowledgeSource(input: any) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  return (
    await pool.query(
      `INSERT INTO crm_ai_knowledge_sources(knowledge_base_id,source_type,title,source_url,content,metadata,status) VALUES($1,$2,$3,$4,$5,$6,'ready') RETURNING id,title,status`,
      [
        input.knowledgeBaseId,
        input.sourceType,
        input.title,
        input.sourceUrl || null,
        input.content || null,
        JSON.stringify(input.metadata || {}),
      ]
    )
  ).rows[0];
}
export async function deleteKnowledgeSource(id: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  return {
    deleted: Boolean(
      (
        await pool.query(
          `DELETE FROM crm_ai_knowledge_sources WHERE id=$1 RETURNING id`,
          [id]
        )
      ).rows[0]
    ),
  };
}

const BOT_TRIGGER_TYPES = new Set(["new_conversation", "new_lead", "message_received", "incoming_media", "outside_hours", "keyword", "conversation_finalized", "manual_nps", "commercial_service_closed", "delivery_confirmed", "sac_resolution", "conversation_assigned", "conversation_tagged", "opportunity_stage_changed"]);

export async function saveBotFlow(input: any, actor: string) {
  const pool = await getPool();
  if (!BOT_TRIGGER_TYPES.has(String(input.triggerType))) throw new Error("Gatilho de automação inválido.");
  if (!pool) throw new Error("Banco de dados indisponível.");
  if (input.triggerType === "outside_hours") {
    const config = input.triggerConfig || {};
    const hasWindow = config.start !== undefined || config.end !== undefined;
    if (hasWindow && (!isClockTime(config.start) || !isClockTime(config.end)))
      throw new Error("Informe horários válidos para o início e o fim do expediente.");
  }
  const organization = await getDefaultOrganization();
  return (
    await pool.query(
      `INSERT INTO crm_bot_flows(id,organization_id,name,description,trigger_type,trigger_config,channel_id,nodes,edges,status,published_at,created_by) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7::uuid,$8,$9,$10,CASE WHEN $10='published' THEN now() ELSE NULL END,$11) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,trigger_type=excluded.trigger_type,trigger_config=excluded.trigger_config,channel_id=excluded.channel_id,nodes=excluded.nodes,edges=excluded.edges,status=excluded.status,published_at=CASE WHEN excluded.status='published' THEN now() ELSE crm_bot_flows.published_at END,version=crm_bot_flows.version+1,updated_at=now() RETURNING id,name,status,version`,
      [
        input.id || null,
        organization.id,
        input.name,
        input.description || null,
        input.triggerType || "new_conversation",
        JSON.stringify(input.triggerConfig || {}),
        input.channelId || null,
        JSON.stringify(input.nodes || []),
        JSON.stringify(input.edges || []),
        input.status || "draft",
        actor,
      ]
    )
  ).rows[0];
}
export async function deleteBotFlow(id: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  return {
    deleted: Boolean(
      (
        await pool.query(`DELETE FROM crm_bot_flows WHERE id=$1 RETURNING id`, [
          id,
        ])
      ).rows[0]
    ),
  };
}

type BotNode = { id: string; type: string; content?: string; variable?: string; condition?: { fact?: string; operator?: string; value?: unknown }; data?: Record<string, any> };
type BotEdge = { source: string; target: string; sourceHandle?: string | null };

const nodeValue = (node: BotNode, key: string) => node[key as keyof BotNode] ?? node.data?.[key];
function renderFlowText(value: string, context: Record<string, any>) {
  const variables = { ...context, ...(context.answers || {}) };
  return value.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (placeholder, key: string) => {
    const resolved = variables[key] ?? variables[key.toLowerCase()];
    return resolved == null || typeof resolved === "object" ? placeholder : String(resolved);
  });
}
const nextNodeId = (edges: BotEdge[], source: string, branch?: boolean) => {
  const preferred = branch == null ? null : edges.find(edge => edge.source === source && edge.sourceHandle === String(branch));
  return preferred?.target ?? edges.find(edge => edge.source === source && (!edge.sourceHandle || edge.sourceHandle === "default"))?.target ?? null;
};

async function conditionMatches(node: BotNode, context: Record<string, any>) {
  const condition = (nodeValue(node, "condition") || {}) as Record<string, any>;
  const fact = String(condition.fact || "lastMessage");
  const operator = String(condition.operator || "includesText");
  const engine = new Engine();
  engine.addOperator("includesText", (left, right) => String(left ?? "").toLocaleLowerCase("pt-BR").includes(String(right ?? "").toLocaleLowerCase("pt-BR")));
  engine.addOperator("lessThanOrEqual", (left, right) => Number(left) <= Number(right));
  engine.addRule({ conditions: { all: [{ fact, operator, value: condition.value ?? "" }] }, event: { type: "matched" } });
  const result = await engine.run({ ...context, ...(context.answers || {}) });
  return result.events.some(event => event.type === "matched");
}

async function sendBotText(pool: any, flowId: string, executionId: string, nodeId: string, conversationId: string, instanceName: string, externalKey: string, phone: string, text: string, sourceMessageId: string, expectedVersion: number, explicitTrigger = false) {
  const client = await pool.connect();
  let result: any;
  try {
  await client.query("BEGIN");
  const c = (await client.query(`SELECT automation_state,automation_authorized,automation_version,ai_mode,status,conversation_type,assigned_to FROM crm_conversations WHERE id=$1 FOR UPDATE`, [conversationId])).rows[0];
  if (!c || (!explicitTrigger && (!c.automation_authorized || c.automation_state !== "ai_active" || c.ai_mode !== "assist" || c.status === "closed")) || c.conversation_type !== "individual" || Number(c.automation_version) !== expectedVersion) {
    await recordAIAuthorization(client,{conversationId,messageId:sourceMessageId,instanceName,origin:"bot",state:c?.automation_state ?? null,responsible:c?.assigned_to ?? null,decision:"canceled",reason:"bot_state_changed_before_send"});
    await client.query("COMMIT");
    throw new Error("O fluxo foi cancelado porque o estado da conversa mudou.");
  }
  const intentId = `${sourceMessageId}:bot:${nodeId}`;
  await client.query(`INSERT INTO crm_ai_outbound_intents(conversation_id,instance_name,external_key,recipient_phone,source_message_id,body_hash) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(instance_name,source_message_id) DO UPDATE SET status='sending',body_hash=excluded.body_hash,updated_at=now()`, [conversationId,instanceName,externalKey,phone,intentId,createHash("sha256").update(text).digest("hex")]);
  result = await evolutionApi.sendText(instanceName, phone, text);
  const externalId = result?.key?.id ?? result?.data?.key?.id ?? `bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await client.query(`UPDATE crm_ai_outbound_intents SET status=CASE WHEN status='observed' THEN status ELSE 'sent' END,external_id=$2,updated_at=now() WHERE instance_name=$1 AND source_message_id=$3`,[instanceName,externalId,intentId]);
  await client.query(`INSERT INTO crm_messages(evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type) VALUES($1,$2,$3,'outbound',$4,$5,'text') ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`, [instanceName, externalId, externalKey, text, JSON.stringify({ source: "bot", flowId, nodeId })]);
  await client.query(`UPDATE crm_conversations SET last_message_at=now(),last_message_text=$2,first_responded_at=coalesce(first_responded_at,now()),waiting_since=null WHERE id=$1`, [conversationId, text]);
  await client.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'message_sent',$3)`, [executionId, nodeId, JSON.stringify({ text, externalId })]);
  await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    await pool.query(`UPDATE crm_ai_outbound_intents SET status='failed',updated_at=now() WHERE instance_name=$1 AND source_message_id=$2 AND status='sending'`, [instanceName,`${sourceMessageId}:bot:${nodeId}`]).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

async function sendBotMedia(pool: any, flowId: string, executionId: string, nodeId: string, conversationId: string, instanceName: string, externalKey: string, phone: string, mediaType: "image" | "video" | "audio" | "document", media: string, caption: string, sourceMessageId: string, expectedVersion: number, explicitTrigger = false) {
  const client = await pool.connect();
  try {
  await client.query("BEGIN");
  const c = (await client.query(`SELECT automation_state,automation_authorized,automation_version,ai_mode,status,conversation_type,assigned_to FROM crm_conversations WHERE id=$1 FOR UPDATE`, [conversationId])).rows[0];
  if (!c || (!explicitTrigger && (!c.automation_authorized || c.automation_state !== "ai_active" || c.ai_mode !== "assist" || c.status === "closed")) || c.conversation_type !== "individual" || Number(c.automation_version) !== expectedVersion) {
    await recordAIAuthorization(client,{conversationId,messageId:sourceMessageId,instanceName,origin:"bot",state:c?.automation_state ?? null,responsible:c?.assigned_to ?? null,decision:"canceled",reason:"bot_state_changed_before_send"});
    await client.query("COMMIT");
    throw new Error("O fluxo foi cancelado porque o estado da conversa mudou.");
  }
  const intentId = `${sourceMessageId}:bot:${nodeId}`;
  await client.query(`INSERT INTO crm_ai_outbound_intents(conversation_id,instance_name,external_key,recipient_phone,source_message_id,body_hash) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(instance_name,source_message_id) DO UPDATE SET status='sending',body_hash=excluded.body_hash,updated_at=now()`, [conversationId,instanceName,externalKey,phone,intentId,createHash("sha256").update(caption || `[${mediaType}]`).digest("hex")]);
  const result: any = await evolutionApi.sendMedia(instanceName, phone, mediaType, media, caption);
  const externalId = result?.key?.id ?? result?.data?.key?.id ?? `bot-media-${Date.now()}`;
  await client.query(`UPDATE crm_ai_outbound_intents SET status=CASE WHEN status='observed' THEN status ELSE 'sent' END,external_id=$2,updated_at=now() WHERE instance_name=$1 AND source_message_id=$3`,[instanceName,externalId,intentId]);
  await client.query(`INSERT INTO crm_messages(evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type,media_url) VALUES($1,$2,$3,'outbound',$4,$5,$6,$7) ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`, [instanceName, externalId, externalKey, caption, JSON.stringify({ source: "bot", flowId, nodeId }), mediaType, media]);
  await client.query(`UPDATE crm_conversations SET last_message_at=now(),last_message_text=$2,first_responded_at=coalesce(first_responded_at,now()),waiting_since=null WHERE id=$1`, [conversationId, caption || `[${mediaType}]`]);
  await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    await pool.query(`UPDATE crm_ai_outbound_intents SET status='failed',updated_at=now() WHERE instance_name=$1 AND source_message_id=$2 AND status='sending'`, [instanceName,`${sourceMessageId}:bot:${nodeId}`]).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

async function recordBotData(pool: any, flow: any, executionId: string, node: BotNode, conversationId: string, context: Record<string, any>) {
  const field = String(nodeValue(node, "field") || "").trim();
  const source = String(nodeValue(node, "sourceVariable") || "").trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(field) || !source)
    throw new Error("Configure o campo e a variável de origem do bloco de registro.");
  const value = (context.answers || {})[source] ?? context[source];
  if (value == null || typeof value === "object") throw new Error(`Não há um valor simples disponível na variável “${source}”.`);
  const organizationId = flow.organization_id;
  const saved = await pool.query(
    `UPDATE contacts SET raw_data=(CASE WHEN jsonb_typeof(raw_data)='object' THEN raw_data ELSE '{}'::jsonb END) ||
       jsonb_build_object('botData',COALESCE(CASE WHEN jsonb_typeof(raw_data->'botData')='object' THEN raw_data->'botData' ELSE '{}'::jsonb END,'{}'::jsonb) || jsonb_build_object($2,to_jsonb($3::text))),updated_at=now()
     WHERE id=(SELECT ct.id FROM contacts ct JOIN crm_conversations c ON regexp_replace(coalesce(ct.phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g')
       WHERE c.id=$1 AND ct.organization_id=$4 ORDER BY ct.updated_at DESC LIMIT 1) RETURNING id`,
    [conversationId, field, String(value).slice(0, 4000), organizationId],
  );
  if (!saved.rows[0]) throw new Error("Não encontrei um cadastro de cliente associado ao telefone desta conversa para registrar o dado.");
  await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'data_recorded',$3)`, [executionId,node.id,JSON.stringify({field,contactId:saved.rows[0].id})]);
}

async function runExternalRequest(pool: any, executionId: string, node: BotNode, context: Record<string, any>) {
  const rawUrl = renderFlowText(String(nodeValue(node, "url") || ""), context).trim();
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new Error("O bloco de solicitação externa precisa de uma URL válida."); }
  const allowed = new Set(String(process.env.BOT_HTTP_ALLOWED_HOSTS || "").split(",").map(host => host.trim().toLowerCase()).filter(Boolean));
  if (url.protocol !== "https:" || url.username || url.password || !allowed.has(url.hostname.toLowerCase()))
    throw new Error("Solicitação externa bloqueada: use HTTPS e configure o domínio exato em BOT_HTTP_ALLOWED_HOSTS no servidor.");
  const method = String(nodeValue(node,"method") || "GET").toUpperCase();
  if (!["GET","POST","PUT","PATCH"].includes(method)) throw new Error("Método HTTP não permitido.");
  const bodyTemplate = String(nodeValue(node,"requestBody") || "");
  const body = bodyTemplate ? renderFlowText(bodyTemplate, context) : "";
  if (body.length > 50_000) throw new Error("O conteúdo da solicitação externa excede 50 KB.");
  const headers: Record<string,string> = { Accept: "application/json, text/plain;q=0.9" };
  if (body) headers["Content-Type"] = "application/json";
  const credentialEnv = String(nodeValue(node,"credentialEnvVar") || "").trim();
  if (credentialEnv) {
    if (!/^[A-Z_][A-Z0-9_]{1,79}$/.test(credentialEnv)) throw new Error("Nome de variável de credencial inválido.");
    const secret = process.env[credentialEnv];
    if (!secret) throw new Error(`A variável ${credentialEnv} não está configurada no servidor.`);
    headers.Authorization = `Bearer ${secret}`;
  }
  const response = await fetch(url, { method, headers, body: body || undefined, redirect: "error", signal: AbortSignal.timeout(10_000) });
  const responseText = (await response.text()).slice(0, 5000);
  if (!response.ok) throw new Error(`A solicitação externa falhou (HTTP ${response.status}).`);
  const variable = String(nodeValue(node,"responseVariable") || "").trim();
  if (variable) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(variable)) throw new Error("Nome de variável de resposta inválido.");
    try { context[variable] = JSON.parse(responseText); } catch { context[variable] = responseText; }
  }
  await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'external_request_completed',$3)`, [executionId,node.id,JSON.stringify({host:url.hostname,method,status:response.status})]);
}

async function runBot(pool: any, flow: any, execution: any, conversationId: string, instanceName: string, externalKey: string, phone: string, startNodeId: string | null, context: Record<string, any>, sourceMessageId: string, expectedVersion: number, explicitTrigger = false) {
  const nodes = (Array.isArray(flow.nodes) ? flow.nodes : []) as BotNode[];
  const edges = (Array.isArray(flow.edges) ? flow.edges : []) as BotEdge[];
  let currentId = startNodeId;
  let steps = 0;
  while (currentId && steps++ < 60) {
    const node = nodes.find(item => item.id === currentId);
    if (!node) break;
    await pool.query(`UPDATE crm_bot_executions SET status='running',current_node_id=$2,context=$3 WHERE id=$1`, [execution.id, node.id, JSON.stringify(context)]);
    await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'node_entered',$3)`, [execution.id, node.id, JSON.stringify({ type: node.type })]);
    if (node.type === "start") { currentId = nextNodeId(edges, node.id); continue; }
    if (node.type === "condition") {
      const matched = await conditionMatches(node, context);
      await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'condition_evaluated',$3)`, [execution.id, node.id, JSON.stringify({ matched })]);
      currentId = nextNodeId(edges, node.id, matched); continue;
    }
    if (node.type === "transfer") {
      const target = String(nodeValue(node, "content") || "human");
      const departmentName = target === "commercial" ? "Comercial" : target === "support" ? "Atendimento" : target;
      const department = target === "human" ? null : (await pool.query(`SELECT id FROM crm_departments WHERE lower(name)=lower($1) AND active=true LIMIT 1`, [departmentName])).rows[0];
      const current = (await pool.query(`SELECT assigned_to,assigned_department_id FROM crm_conversations WHERE id=$1`, [conversationId])).rows[0];
      const departmentId = department?.id ?? current?.assigned_department_id ?? null;
      await pool.query(`UPDATE crm_conversations SET assigned_to=NULL,assigned_department_id=$2 WHERE id=$1`, [conversationId, departmentId]);
      await pool.query(`INSERT INTO crm_conversation_transfers(conversation_id,from_assignee,to_assignee,department_id,reason,transferred_by,transfer_kind,availability_at_transfer,transfer_result)
        VALUES($1,$2,NULL,$3,$4,$5,'contingency','not_checked','queued')`, [conversationId, current?.assigned_to ?? null, departmentId, `Transferencia do fluxo ${flow.name || flow.id}`, `bot:${flow.id}`]);
      await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'transferred',$3)`, [execution.id, node.id, JSON.stringify({ target: departmentName, aiContinues: true })]);
      currentId = nextNodeId(edges, node.id); continue;
    }
    if (node.type === "record_data") {
      await recordBotData(pool, flow, execution.id, node, conversationId, context);
      currentId = nextNodeId(edges, node.id); continue;
    }
    if (node.type === "external_request") {
      await runExternalRequest(pool, execution.id, node, context);
      currentId = nextNodeId(edges, node.id); continue;
    }
    const text = renderFlowText(String(nodeValue(node, "content") || "").trim(), context);
    if (["message", "question"].includes(node.type) && text) await sendBotText(pool, flow.id, execution.id, node.id, conversationId, instanceName, externalKey, phone, text, sourceMessageId, expectedVersion, explicitTrigger);
    if (node.type === "send_link") {
      const url = renderFlowText(String(nodeValue(node,"url") || "").trim(), context);
      let parsed: URL;
      try { parsed = new URL(url); } catch { throw new Error("Configure um link válido no bloco."); }
      if (!["http:","https:"].includes(parsed.protocol)) throw new Error("O link deve usar HTTP ou HTTPS.");
      const label = renderFlowText(String(nodeValue(node,"label") || "Acesse aqui"), context);
      await sendBotText(pool, flow.id, execution.id, node.id, conversationId, instanceName, externalKey, phone, `${label}: ${url}`, sourceMessageId, expectedVersion, explicitTrigger);
    }
    if (node.type === "media") {
      const media = String(nodeValue(node, "media") || "").trim();
      if (media) await sendBotMedia(pool, flow.id, execution.id, node.id, conversationId, instanceName, externalKey, phone, String(nodeValue(node, "mediaType") || "image") as any, media, text, sourceMessageId, expectedVersion, explicitTrigger);
    }
    if (node.type === "question") {
      await pool.query(`UPDATE crm_bot_executions SET status='waiting',current_node_id=$2,context=$3 WHERE id=$1`, [execution.id, node.id, JSON.stringify(context)]);
      return "waiting";
    }
    currentId = nextNodeId(edges, node.id);
  }
  const status = steps >= 60 ? "failed" : "completed";
  await pool.query(`UPDATE crm_bot_executions SET status=$2,current_node_id=$3,context=$4,completed_at=CASE WHEN $2='completed' THEN now() ELSE NULL END WHERE id=$1`, [execution.id, status, currentId, JSON.stringify(context)]);
  return status;
}

function isClockTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false;
  return true;
}

export function isOutsideTimeWindow(current: string, start: string, end: string) {
  if (!isClockTime(current) || !isClockTime(start) || !isClockTime(end) || start > end)
    throw new Error("Horário de atendimento inválido.");
  return current < start || current > end;
}

async function outsideBusinessHours(pool: any, organizationId: string, rawConfig: unknown) {
  const config = rawConfig && typeof rawConfig === "object" ? rawConfig as Record<string, unknown> : {};
  const timezone = typeof config.timezone === "string" && config.timezone ? config.timezone : null;
  if (config.start !== undefined || config.end !== undefined) {
    if (!isClockTime(config.start) || !isClockTime(config.end))
      throw new Error("O fluxo fora do expediente precisa de horários válidos.");
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone || "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const hour = values.hour === "24" ? "00" : values.hour;
    return isOutsideTimeWindow(`${hour}:${values.minute}`, config.start, config.end);
  }
  const row = (await pool.query(`SELECT timezone,schedule FROM crm_business_hours WHERE organization_id=$1 AND active=true ORDER BY updated_at DESC LIMIT 1`, [organizationId])).rows[0];
  if (!row) return false;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: row.timezone || "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = String(values.weekday || "").toLowerCase().slice(0, 3);
  const current = `${values.hour === "24" ? "00" : values.hour}:${values.minute}`;
  const aliases: Record<string, string[]> = { sun: ["sun", "sunday", "domingo"], mon: ["mon", "monday", "segunda"], tue: ["tue", "tuesday", "terca", "terça"], wed: ["wed", "wednesday", "quarta"], thu: ["thu", "thursday", "quinta"], fri: ["fri", "friday", "sexta"], sat: ["sat", "saturday", "sabado", "sábado"] };
  const schedule = row.schedule || {};
  const rule = Object.entries(schedule).find(([key]) => aliases[day]?.includes(key.toLowerCase()))?.[1] as any;
  if (!rule || rule.active === false || rule.enabled === false) return true;
  const start = rule.start || rule.from || "00:00", end = rule.end || rule.to || "23:59";
  if (!isClockTime(start) || !isClockTime(end)) throw new Error("Horário comercial cadastrado inválido.");
  return isOutsideTimeWindow(current, start, end);
}

export async function executeInboundBot(conversationId: string, instanceName: string, externalKey: string, phone: string, inboundText = "", triggerExternalId = "", expectedVersion = -1, isNewLead = false, resumeOnly = false, inboundType = "text") {
  const pool = await getPool();
  if (!pool) return { executed: 0 };
  const organization = await getDefaultOrganization();
  const scopedExternalKey = `${instanceName}:${externalKey}`;
  const scopedTriggerId = triggerExternalId ? `${instanceName}:${triggerExternalId}` : "";
  const waiting = (await pool.query(`SELECT e.*,f.nodes,f.edges,f.organization_id,f.trigger_type FROM crm_bot_executions e JOIN crm_bot_flows f ON f.id=e.flow_id WHERE e.external_key=$1 AND e.status='waiting' AND f.status='published' AND f.organization_id=$2 ORDER BY e.started_at DESC LIMIT 1`, [scopedExternalKey, organization.id])).rows[0];
  if (waiting) {
    const explicitResume = ["new_lead", "conversation_finalized", "manual_nps", "commercial_service_closed", "delivery_confirmed", "sac_resolution"].includes(waiting.trigger_type);
    if (resumeOnly && !explicitResume) return { executed: 0 };
    const nodes = (Array.isArray(waiting.nodes) ? waiting.nodes : []) as BotNode[];
    const edges = (Array.isArray(waiting.edges) ? waiting.edges : []) as BotEdge[];
    const question = nodes.find(node => node.id === waiting.current_node_id);
    const context = { ...(waiting.context || {}), lastMessage: inboundText, answers: { ...(waiting.context?.answers || {}), [String(question ? nodeValue(question, "variable") || question.id : "answer")]: inboundText } };
    if (waiting.trigger_type === "sac_resolution" && String(nodeValue(question || { id: "", type: "question" }, "variable") || "") === "sac_resolvido" && waiting.context?.sacCaseId) {
      const normalized = inboundText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
      const confirmed = /^(sim\b|1\b|totalmente\b|resolvido\b)/.test(normalized);
      await pool.query(`UPDATE crm_delivery_confirmations SET issue_status=$2,details=CASE WHEN $2='open' THEN $3 ELSE details END,resolved_at=CASE WHEN $2='resolved' THEN now() ELSE NULL END WHERE id=$1 AND conversation_id=$4`, [waiting.context.sacCaseId, confirmed ? "resolved" : "open", inboundText.trim().slice(0, 4000), conversationId]);
    }
    if (waiting.trigger_type === "sac_resolution" && String(nodeValue(question || { id: "", type: "question" }, "variable") || "") === "sac_pendente" && waiting.context?.sacCaseId) {
      await pool.query(`UPDATE crm_delivery_confirmations SET issue_status='open',details=$2,resolved_at=NULL WHERE id=$1 AND conversation_id=$3`, [waiting.context.sacCaseId, inboundText.trim().slice(0, 4000), conversationId]);
    }
    await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'answer_received',$3)`, [waiting.id, waiting.current_node_id, JSON.stringify({ text: inboundText })]);
    await runBot(pool, waiting, waiting, conversationId, instanceName, externalKey, phone, question ? nextNodeId(edges, question.id) : null, context, triggerExternalId, expectedVersion, explicitResume);
    return { executed: 1, resumed: true };
  }
  if (resumeOnly) return { executed: 0 };
  const flows = (await pool.query(`SELECT id,organization_id,trigger_type,trigger_config,nodes,edges FROM crm_bot_flows WHERE organization_id=$1 AND status='published' ORDER BY CASE WHEN trigger_type='outside_hours' THEN 0 ELSE 1 END,published_at DESC NULLS LAST LIMIT 20`, [organization.id])).rows;
  for (const flow of flows) {
    const keyword = String(flow.trigger_config?.keyword || "").trim().toLocaleLowerCase("pt-BR");
    const mediaMessage = !["text", "reaction", "unknown", ""].includes(String(inboundType).toLowerCase());
    const matches = flow.trigger_type === "new_conversation" || (flow.trigger_type === "new_lead" && isNewLead) || flow.trigger_type === "message_received" || (flow.trigger_type === "incoming_media" && mediaMessage) || (flow.trigger_type === "keyword" && keyword && inboundText.toLocaleLowerCase("pt-BR").includes(keyword)) || (flow.trigger_type === "outside_hours" && await outsideBusinessHours(pool, flow.organization_id, flow.trigger_config));
    if (!matches) continue;
    const executionKey = flow.trigger_type === "new_conversation" ? `conversation:${scopedExternalKey}` : scopedTriggerId;
    if (!executionKey) throw new Error("O evento recebido não possui identificador para execução idempotente.");
    const execution = (await pool.query(`INSERT INTO crm_bot_executions(flow_id,external_key,trigger_external_id,status,context) VALUES($1,$2,$3,'started',$4) ON CONFLICT DO NOTHING RETURNING *`, [flow.id, scopedExternalKey, executionKey, JSON.stringify({ lastMessage: inboundText, phone, answers: {} })])).rows[0];
    if (!execution) continue;
    const nodes = (Array.isArray(flow.nodes) ? flow.nodes : []) as BotNode[];
    const start = nodes.find(node => node.type === "start") || nodes[0];
    await runBot(pool, flow, execution, conversationId, instanceName, externalKey, phone, start?.id || null, execution.context || {}, triggerExternalId, expectedVersion);
    return { executed: 1, resumed: false };
  }
  return { executed: 0 };
}

export async function executeConversationBotTrigger(conversationId: string, triggerType: "new_lead" | "conversation_finalized" | "manual_nps" | "commercial_service_closed" | "delivery_confirmed" | "sac_resolution" | "conversation_assigned" | "conversation_tagged" | "opportunity_stage_changed", triggerId: string, extraContext: Record<string, unknown> = {}) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const conversation = (await pool.query(`SELECT id,evolution_instance_name,external_key,phone,display_name,automation_version,conversation_type,status FROM crm_conversations WHERE id=$1`, [conversationId])).rows[0];
  if (!conversation) throw new Error("Conversa não encontrada.");
  if (conversation.conversation_type !== "individual") throw new Error("Automações de contato não são executadas em grupos.");
  const instanceName = String(conversation.evolution_instance_name);
  const externalKey = String(conversation.external_key);
  const scopedExternalKey = `${instanceName}:${externalKey}`;
  const executionKey = `${instanceName}:${triggerType}:${triggerId}`;
  const flows = (await pool.query(`SELECT id,organization_id,trigger_type,trigger_config,nodes,edges FROM crm_bot_flows WHERE organization_id=$1 AND status='published' AND trigger_type=$2 ORDER BY published_at DESC NULLS LAST`, [organization.id, triggerType])).rows;
  for (const flow of flows) {
    if (triggerType === "conversation_tagged" && flow.trigger_config?.tagId && flow.trigger_config.tagId !== extraContext.tagId) continue;
    if (triggerType === "opportunity_stage_changed" && flow.trigger_config?.stageId && flow.trigger_config.stageId !== extraContext.stageId) continue;
    const execution = (await pool.query(`INSERT INTO crm_bot_executions(flow_id,external_key,trigger_external_id,status,context) VALUES($1,$2,$3,'started',$4) ON CONFLICT DO NOTHING RETURNING *`, [flow.id, scopedExternalKey, executionKey, JSON.stringify({ triggerType, phone: conversation.phone, contactName: conversation.display_name || "", answers: {}, ...extraContext })])).rows[0];
    if (!execution) continue;
    const nodes = (Array.isArray(flow.nodes) ? flow.nodes : []) as BotNode[];
    const start = nodes.find(node => node.type === "start") || nodes[0];
    await runBot(pool, flow, execution, conversationId, instanceName, externalKey, String(conversation.phone || ""), start?.id || null, execution.context || {}, executionKey, Number(conversation.automation_version), true);
  }
  return { triggered: flows.length > 0, flows: flows.length };
}
