import { getDefaultOrganization, getPool } from "./db";
import { evolutionApi } from "./evolution";
import { Engine } from "json-rules-engine";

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
  const result = await pool.query(
    `INSERT INTO crm_ai_agents(id,organization_id,name,agent_type,provider,model,objective,description,instructions,knowledge_context,temperature,enabled,identity,behavior,skills,conversation_flow,activation,status) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT(id) DO UPDATE SET name=excluded.name,agent_type=excluded.agent_type,provider=excluded.provider,model=excluded.model,objective=excluded.objective,description=excluded.description,instructions=excluded.instructions,knowledge_context=excluded.knowledge_context,temperature=excluded.temperature,enabled=excluded.enabled,identity=excluded.identity,behavior=excluded.behavior,skills=excluded.skills,conversation_flow=excluded.conversation_flow,activation=excluded.activation,status=excluded.status,updated_at=now() RETURNING id,name,status`,
    [
      id,
      organization.id,
      input.name,
      input.agentType || "triage",
      input.provider || "Groq",
      input.model || "openai/gpt-oss-20b",
      input.objective || "",
      input.description || null,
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
  await pool.query(`DELETE FROM crm_ai_agent_knowledge WHERE agent_id=$1`, [
    agent.id,
  ]);
  for (const baseId of Array.isArray(input.knowledgeBaseIds)
    ? input.knowledgeBaseIds
    : [])
    await pool.query(
      `INSERT INTO crm_ai_agent_knowledge(agent_id,knowledge_base_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,
      [agent.id, baseId]
    );
  return agent;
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

export async function saveBotFlow(input: any, actor: string) {
  const pool = await getPool();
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
  engine.addRule({ conditions: { all: [{ fact, operator, value: condition.value ?? "" }] }, event: { type: "matched" } });
  const result = await engine.run({ ...context, ...(context.answers || {}) });
  return result.events.some(event => event.type === "matched");
}

async function sendBotText(pool: any, flowId: string, executionId: string, nodeId: string, externalKey: string, phone: string, text: string) {
  const result: any = await evolutionApi.sendText(phone, text);
  const externalId = result?.key?.id ?? result?.data?.key?.id ?? `bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await pool.query(`INSERT INTO crm_messages(external_id,external_key,direction,body,raw_data,message_type) VALUES($1,$2,'outbound',$3,$4,'text') ON CONFLICT(external_id) DO NOTHING`, [externalId, externalKey, text, JSON.stringify({ source: "bot", flowId, nodeId })]);
  await pool.query(`UPDATE crm_conversations SET last_message_at=now(),last_message_text=$2,first_responded_at=coalesce(first_responded_at,now()),waiting_since=null WHERE external_key=$1`, [externalKey, text]);
  await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'message_sent',$3)`, [executionId, nodeId, JSON.stringify({ text, externalId })]);
}

async function runBot(pool: any, flow: any, execution: any, externalKey: string, phone: string, startNodeId: string | null, context: Record<string, any>) {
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
      await pool.query(`UPDATE crm_conversations SET assigned_department_id=coalesce($2,assigned_department_id),ai_mode='manual' WHERE external_key=$1`, [externalKey, department?.id ?? null]);
      await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'transferred',$3)`, [execution.id, node.id, JSON.stringify({ target: departmentName })]);
      currentId = nextNodeId(edges, node.id); continue;
    }
    const text = String(nodeValue(node, "content") || "").trim();
    if (["message", "question"].includes(node.type) && text) await sendBotText(pool, flow.id, execution.id, node.id, externalKey, phone, text);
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

export async function executeInboundBot(externalKey: string, phone: string, inboundText = "", triggerExternalId = "") {
  const pool = await getPool();
  if (!pool) return { executed: 0 };
  const organization = await getDefaultOrganization();
  const waiting = (await pool.query(`SELECT e.*,f.nodes,f.edges,f.organization_id FROM crm_bot_executions e JOIN crm_bot_flows f ON f.id=e.flow_id WHERE e.external_key=$1 AND e.status='waiting' AND f.status='published' AND f.organization_id=$2 ORDER BY e.started_at DESC LIMIT 1`, [externalKey, organization.id])).rows[0];
  if (waiting) {
    const nodes = (Array.isArray(waiting.nodes) ? waiting.nodes : []) as BotNode[];
    const edges = (Array.isArray(waiting.edges) ? waiting.edges : []) as BotEdge[];
    const question = nodes.find(node => node.id === waiting.current_node_id);
    const context = { ...(waiting.context || {}), lastMessage: inboundText, answers: { ...(waiting.context?.answers || {}), [String(question ? nodeValue(question, "variable") || question.id : "answer")]: inboundText } };
    await pool.query(`INSERT INTO crm_bot_execution_events(execution_id,node_id,event_type,payload) VALUES($1,$2,'answer_received',$3)`, [waiting.id, waiting.current_node_id, JSON.stringify({ text: inboundText })]);
    await runBot(pool, waiting, waiting, externalKey, phone, question ? nextNodeId(edges, question.id) : null, context);
    return { executed: 1, resumed: true };
  }
  const flows = (await pool.query(`SELECT id,organization_id,trigger_type,trigger_config,nodes,edges FROM crm_bot_flows WHERE organization_id=$1 AND status='published' ORDER BY CASE WHEN trigger_type='outside_hours' THEN 0 ELSE 1 END,published_at DESC NULLS LAST LIMIT 20`, [organization.id])).rows;
  for (const flow of flows) {
    const keyword = String(flow.trigger_config?.keyword || "").trim().toLocaleLowerCase("pt-BR");
    const matches = flow.trigger_type === "new_conversation" || flow.trigger_type === "message_received" || (flow.trigger_type === "keyword" && keyword && inboundText.toLocaleLowerCase("pt-BR").includes(keyword)) || (flow.trigger_type === "outside_hours" && await outsideBusinessHours(pool, flow.organization_id, flow.trigger_config));
    if (!matches) continue;
    const executionKey = flow.trigger_type === "new_conversation" ? `conversation:${externalKey}` : triggerExternalId;
    if (!executionKey) throw new Error("O evento recebido não possui identificador para execução idempotente.");
    const execution = (await pool.query(`INSERT INTO crm_bot_executions(flow_id,external_key,trigger_external_id,status,context) VALUES($1,$2,$3,'started',$4) ON CONFLICT DO NOTHING RETURNING *`, [flow.id, externalKey, executionKey, JSON.stringify({ lastMessage: inboundText, phone, answers: {} })])).rows[0];
    if (!execution) continue;
    const nodes = (Array.isArray(flow.nodes) ? flow.nodes : []) as BotNode[];
    const start = nodes.find(node => node.type === "start") || nodes[0];
    await runBot(pool, flow, execution, externalKey, phone, start?.id || null, execution.context || {});
    return { executed: 1, resumed: false };
  }
  return { executed: 0 };
}
