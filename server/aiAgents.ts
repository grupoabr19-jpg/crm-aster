import { ENV } from "./_core/env";
import { getDefaultOrganization, getPool } from "./db";
import { runtimeAICredential } from "./serviceAdministration";
import { evolutionApi } from "./evolution";

export type AgentRoute = "triage" | "specialist";
export type LeadStage =
  | "novo"
  | "qualificando"
  | "cotacao"
  | "negociacao"
  | "ganho"
  | "perdido";

export interface AgentDecision {
  route: AgentRoute;
  intent: string;
  leadStage: LeadStage;
  confidence: number;
  collected: { name?: string; cnpj?: string; need?: string; product?: string };
  reply: string;
  reason: string;
}

const TRIAGE_SYSTEM = `Você é o agente de triagem do Grupo ABR. Classifique a intenção, extraia nome, CNPJ, necessidade e produto, e indique a etapa do funil. Responda SOMENTE JSON válido com: route (triage ou specialist), intent, leadStage (novo, qualificando, cotacao, negociacao, ganho ou perdido), confidence (0 a 1), collected (name, cnpj, need, product), reply e reason. Use specialist somente para pergunta técnica complexa, cotação detalhada ou operação que exija múltiplas consultas/ferramentas.`;
const SPECIALIST_SYSTEM = `Você é o agente especialista e de fechamento do Grupo ABR. Responda com precisão, confirme dados antes de prometer preço/prazo e use as informações do CRM fornecidas no contexto. Se faltar dado, peça-o de forma objetiva.`;

function composeAgentSystem(fallback: string, agent: Record<string, any>, knowledgeSources = "") {
  const flow = Array.isArray(agent.conversationFlow)
    ? agent.conversationFlow
        .map((stage: any, index: number) => `${index + 1}. ${stage.name}: ${stage.objective || ""}`)
        .join("\n")
    : "";
  return [
    fallback,
    agent.objective ? `Objetivo do agente:\n${agent.objective}` : "",
    agent.instructions ? `Instruções personalizadas:\n${agent.instructions}` : "",
    agent.identity && Object.keys(agent.identity).length
      ? `Identidade:\n${JSON.stringify(agent.identity)}`
      : "",
    agent.behavior && Object.keys(agent.behavior).length
      ? `Comportamento:\n${JSON.stringify(agent.behavior)}`
      : "",
    Array.isArray(agent.skills) && agent.skills.length
      ? `Habilidades autorizadas:\n${agent.skills.join(", ")}`
      : "",
    flow ? `Etapas da conversa:\n${flow}` : "",
    agent.knowledgeContext ? `Contexto informado:\n${agent.knowledgeContext}` : "",
    knowledgeSources ? `Base de conhecimento vinculada:\n${knowledgeSources.slice(0, 30000)}` : "",
  ].filter(Boolean).join("\n\n");
}

function parseTriageDecision(raw: string): AgentDecision {
  const json = raw.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
  return normalizeAgentDecision(JSON.parse(json));
}

async function callModel(
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  message: string,
  temperature = 0.1,
  provider = "openai"
): Promise<string> {
  const normalizedProvider = provider.toLowerCase();
  const root = baseUrl.replace(/\/$/, "");
  if (!root || !apiKey || !model)
    throw new Error("Provedor de IA não configurado");
  const signal = AbortSignal.timeout(30_000);
  if (normalizedProvider === "anthropic") {
    const response = await fetch(`${root}/messages`, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      signal,
      body: JSON.stringify({
        model,
        system,
        temperature,
        max_tokens: 1600,
        messages: [{ role: "user", content: message }],
      }),
    });
    const body = await response.text();
    if (!response.ok)
      throw new Error(
        `Provedor de IA retornou ${response.status}: ${body.slice(0, 300)}`
      );
    const data = JSON.parse(body) as { content?: Array<{ text?: string }> };
    return (
      data.content
        ?.map(item => item.text || "")
        .join("\n")
        .trim() || ""
    );
  }
  if (normalizedProvider === "google") {
    const response = await fetch(
      `${root}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          generationConfig: { temperature },
          contents: [{ role: "user", parts: [{ text: message }] }],
        }),
      }
    );
    const body = await response.text();
    if (!response.ok)
      throw new Error(
        `Provedor de IA retornou ${response.status}: ${body.slice(0, 300)}`
      );
    const data = JSON.parse(body) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (
      data.candidates?.[0]?.content?.parts
        ?.map(item => item.text || "")
        .join("\n")
        .trim() || ""
    );
  }
  const response = await fetch(`${root}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: 1600,
      messages: [
        { role: "system", content: system },
        { role: "user", content: message },
      ],
    }),
    signal,
  });
  const body = await response.text();
  if (!response.ok)
    throw new Error(
      `Provedor de IA retornou ${response.status}: ${body.slice(0, 300)}`
    );
  const data = JSON.parse(body) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function configuredAgent(type: AgentRoute, fallback: string) {
  const pool = await getPool();
  if (!pool)
    return {
      system: fallback,
      temperature: 0.1,
      enabled: true,
      provider: "",
      model: "",
    };
  const organization = await getDefaultOrganization();
  const r = await pool.query(
    `SELECT a.id,a.objective,a.instructions,a.knowledge_context AS "knowledgeContext",a.temperature,a.enabled,a.provider,a.model,
      a.identity,a.behavior,a.skills,a.conversation_flow AS "conversationFlow",a.activation,
      coalesce((SELECT string_agg(concat_ws(E'\n',s.title,s.content,s.source_url),E'\n\n') FROM crm_ai_agent_knowledge ak JOIN crm_ai_knowledge_sources s ON s.knowledge_base_id=ak.knowledge_base_id WHERE ak.agent_id=a.id AND s.status='ready'),'') AS "knowledgeSources"
      FROM crm_ai_agents a WHERE a.agent_type=$1 AND a.organization_id=$2 AND a.status='published' ORDER BY a.updated_at DESC LIMIT 1`,
    [type, organization.id]
  );
  const a = r.rows[0];
  if (!a)
    return {
      system: fallback,
      temperature: 0.1,
      enabled: true,
      provider: "Groq",
      model: ENV.groqModel,
    };
  if (a.enabled === false)
    return {
      system: fallback,
      temperature: 0.1,
      enabled: false,
      provider: "",
      model: "",
    };
  return {
    system: composeAgentSystem(fallback, a, String(a.knowledgeSources || "")),
    temperature: Number(a.temperature ?? 0.1),
    enabled: true,
    provider: String(a.provider || ""),
    model: String(a.model || ""),
  };
}

async function configuredRuntime(
  type: AgentRoute,
  provider: string,
  model: string
) {
  const providerKey = provider.toLowerCase().includes("gemini")
    ? "google"
    : provider.toLowerCase();
  const stored = providerKey ? await runtimeAICredential(providerKey) : null;
  if (stored)
    return { ...stored, provider: providerKey, model: model || stored.model };
  const fallback =
    type === "triage" ? await triageRuntime() : await specialistRuntime();
  return { ...fallback, provider: String(fallback.provider).toLowerCase() };
}

export async function triageLead(
  message: string,
  context?: string
): Promise<AgentDecision> {
  const config = await configuredAgent("triage", TRIAGE_SYSTEM);
  if (!config.enabled) throw new Error("Agente de triagem desativado");
  const runtime = await configuredRuntime(
    "triage",
    config.provider,
    config.model
  );
  const raw = await callModel(
    runtime.baseUrl,
    runtime.apiKey,
    runtime.model,
    config.system,
    `${context ? `Contexto do CRM:\n${context}\n\n` : ""}Mensagem do lead:\n${message}`,
    config.temperature,
    runtime.provider
  );
  return parseTriageDecision(raw);
}

export async function previewAgent(input: {
  agentType: AgentRoute;
  provider: string;
  model: string;
  objective: string;
  instructions: string;
  knowledgeContext: string;
  temperature: number;
  identity: Record<string, unknown>;
  behavior: Record<string, unknown>;
  skills: string[];
  conversationFlow: Array<{ name: string; objective?: string }>;
  knowledgeBaseIds: string[];
  message: string;
}) {
  const fallback = input.agentType === "specialist" ? SPECIALIST_SYSTEM : TRIAGE_SYSTEM;
  const providerKey = input.provider.toLowerCase().includes("gemini")
    ? "google"
    : input.provider.toLowerCase();
  let runtime: { baseUrl: string; apiKey: string; model: string } | null =
    await runtimeAICredential(providerKey);
  if (!runtime && providerKey === "groq" && ENV.groqApiKey)
    runtime = { baseUrl: ENV.groqBaseUrl, apiKey: ENV.groqApiKey, model: ENV.groqModel };
  if (!runtime && providerKey === "deepseek" && ENV.deepseekApiKey)
    runtime = { baseUrl: ENV.deepseekBaseUrl, apiKey: ENV.deepseekApiKey, model: ENV.deepseekModel };
  if (!runtime?.apiKey || !runtime.baseUrl)
    throw new Error(`O provedor ${input.provider} não possui uma credencial configurada.`);
  let knowledgeSources = "";
  if (input.knowledgeBaseIds.length) {
    const pool = await getPool();
    if (pool) {
      const organization = await getDefaultOrganization();
      const result = await pool.query(
        `SELECT coalesce(string_agg(concat_ws(E'\n',source.title,source.content,source.source_url),E'\n\n'),'') AS content
         FROM (
           SELECT s.title,left(coalesce(s.content,''),3000) AS content,s.source_url
           FROM crm_ai_knowledge_sources s
           JOIN crm_ai_knowledge_bases b ON b.id=s.knowledge_base_id
           WHERE s.knowledge_base_id=ANY($1::uuid[]) AND b.organization_id=$2 AND s.status='ready'
           ORDER BY s.created_at DESC LIMIT 20
         ) source`,
        [input.knowledgeBaseIds, organization.id]
      );
      knowledgeSources = String(result.rows[0]?.content || "");
    }
  }
  const raw = await callModel(
    runtime.baseUrl,
    runtime.apiKey,
    input.model || runtime.model,
    composeAgentSystem(fallback, input, knowledgeSources),
    input.message,
    input.temperature,
    providerKey
  );
  return {
    reply: input.agentType === "triage" ? parseTriageDecision(raw).reply : raw.trim(),
  };
}

export async function specialistReply(
  message: string,
  context?: string
): Promise<string> {
  const config = await configuredAgent("specialist", SPECIALIST_SYSTEM);
  if (!config.enabled) throw new Error("Agente especialista desativado");
  const runtime = await configuredRuntime(
    "specialist",
    config.provider,
    config.model
  );
  return callModel(
    runtime.baseUrl,
    runtime.apiKey,
    runtime.model,
    config.system,
    `${context ? `Contexto do CRM:\n${context}\n\n` : ""}Solicitação do cliente:\n${message}`,
    config.temperature,
    runtime.provider
  );
}

async function triageRuntime() {
  const saved = await runtimeAICredential("groq");
  return saved
    ? { ...saved, provider: "Groq", fallback: false }
    : {
        provider: "Groq",
        baseUrl: ENV.groqBaseUrl,
        apiKey: ENV.groqApiKey,
        model: ENV.groqModel,
        fallback: false,
      };
}

async function specialistRuntime() {
  const savedDeepseek = await runtimeAICredential("deepseek");
  if (savedDeepseek)
    return { ...savedDeepseek, provider: "DeepSeek", fallback: false };
  if (ENV.deepseekApiKey)
    return {
      provider: "DeepSeek",
      baseUrl: ENV.deepseekBaseUrl,
      apiKey: ENV.deepseekApiKey,
      model: ENV.deepseekModel,
      fallback: false,
    };
  const savedGroq = await runtimeAICredential("groq");
  return savedGroq
    ? { ...savedGroq, provider: "Groq", fallback: true }
    : {
        provider: "Groq",
        baseUrl: ENV.groqBaseUrl,
        apiKey: ENV.groqApiKey,
        model: ENV.groqModel,
        fallback: true,
      };
}

export async function aiProviderStatus() {
  const triage = await triageRuntime();
  const specialist = await specialistRuntime();
  return {
    triage: {
      provider: triage.provider,
      model: triage.model,
      configured: Boolean(triage.apiKey && triage.baseUrl && triage.model),
    },
    specialist: {
      provider: specialist.provider,
      model: specialist.model,
      configured: Boolean(specialist.apiKey && specialist.baseUrl && specialist.model),
      fallback: specialist.fallback,
    },
  };
}

export function shouldEscalate(decision: AgentDecision): boolean {
  return (
    decision.route === "specialist" ||
    decision.intent.toLowerCase().includes("técnic") ||
    decision.intent.toLowerCase().includes("cotação detalhada")
  );
}

const stages: LeadStage[] = [
  "novo",
  "qualificando",
  "cotacao",
  "negociacao",
  "ganho",
  "perdido",
];
export function normalizeAgentDecision(value: unknown): AgentDecision {
  if (!value || typeof value !== "object")
    throw new Error("Resposta inválida do agente de triagem");
  const raw = value as Record<string, any>;
  const leadStage = stages.includes(raw.leadStage) ? raw.leadStage : "novo";
  const collected =
    raw.collected && typeof raw.collected === "object" ? raw.collected : {};
  return {
    route: raw.route === "specialist" ? "specialist" : "triage",
    intent: String(raw.intent || "não classificada").slice(0, 300),
    leadStage,
    confidence: Math.min(1, Math.max(0, Number(raw.confidence) || 0)),
    collected: {
      name: cleanCollected(collected.name, 200),
      cnpj: cleanCollected(collected.cnpj, 30),
      need: cleanCollected(collected.need, 1000),
      product: cleanCollected(collected.product, 500),
    },
    reply: String(raw.reply || "").slice(0, 4000),
    reason: String(raw.reason || "").slice(0, 2000),
  };
}

function cleanCollected(value: unknown, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  return text ? text.slice(0, max) : undefined;
}

export async function processConversationWithAI(
  conversationId: string,
  actor: string,
  sourceMessageId?: string
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const conversation = (
    await pool.query(
      `SELECT c.*,coalesce(o.contact_id,matched.id) AS contact_id
    FROM crm_conversations c
    LEFT JOIN LATERAL (SELECT contact_id FROM crm_opportunities WHERE conversation_id=c.id AND contact_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (SELECT id FROM contacts WHERE regexp_replace(coalesce(phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g') ORDER BY updated_at DESC LIMIT 1) matched ON true
    WHERE c.id=$1`,
      [conversationId]
    )
  ).rows[0];
  if (!conversation) throw new Error("Conversa não encontrada");
  if (conversation.conversation_type === "group")
    throw new Error("A triagem automática não processa grupos");
  if (conversation.ai_mode === "manual")
    throw new Error(
      "Conversa em atendimento manual; reative o assistente antes de processar"
    );
  const messages = (
    await pool.query(
      `SELECT direction,body,created_at FROM crm_messages WHERE external_key=$1 AND trim(body)<>'' ORDER BY created_at DESC LIMIT 20`,
      [conversation.external_key]
    )
  ).rows.reverse();
  const latestInbound = [...messages]
    .reverse()
    .find(item => item.direction === "inbound");
  if (!latestInbound)
    throw new Error("Conversa sem mensagem recebida para classificar");
  const contact = conversation.contact_id
    ? (
        await pool.query(
          `SELECT id,display_name,legal_name,cnpj,phone,email,city,state,owner_name,last_purchase_at,status FROM contacts WHERE id=$1`,
          [conversation.contact_id]
        )
      ).rows[0]
    : null;
  const products = conversation.contact_id
    ? (
        await pool.query(
          `SELECT coalesce(record_data->>'item',record_data->>'product',record_data->>'description') AS product,count(*)::int uses FROM production_import_lines WHERE contact_id=$1 GROUP BY 1 HAVING coalesce(record_data->>'item',record_data->>'product',record_data->>'description') IS NOT NULL ORDER BY uses DESC LIMIT 8`,
          [conversation.contact_id]
        )
      ).rows
    : [];
  const orders = conversation.contact_id
    ? (
        await pool.query(
          `SELECT order_number,order_date,channel,seller_name FROM production_orders WHERE contact_id=$1 ORDER BY order_date DESC NULLS LAST LIMIT 5`,
          [conversation.contact_id]
        )
      ).rows
    : [];
  const contextSnapshot = {
    contact,
    products,
    orders,
    conversation: messages.slice(-12),
  };
  const context = JSON.stringify(contextSnapshot).slice(0, 12_000);
  const decision = await triageLead(String(latestInbound.body), context);
  const escalated = shouldEscalate(decision);
  if (escalated)
    decision.reply = await specialistReply(String(latestInbound.body), context);
  const organization = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let contactId = conversation.contact_id as string | null;
    const cnpj = decision.collected.cnpj?.replace(/\D/g, "") || null;
    if (!contactId && cnpj)
      contactId =
        (
          await client.query(
            "SELECT id FROM contacts WHERE organization_id=$1 AND regexp_replace(coalesce(cnpj,''),'\\D','','g')=$2 LIMIT 1",
            [organization.id, cnpj]
          )
        ).rows[0]?.id ?? null;
    if (!contactId)
      contactId = (
        await client.query(
          `INSERT INTO contacts(organization_id,display_name,legal_name,cnpj,phone,raw_data)
      VALUES($1,$2,$2,$3,$4,$5) RETURNING id`,
          [
            organization.id,
            decision.collected.name ||
              conversation.display_name ||
              conversation.phone,
            cnpj,
            conversation.phone,
            JSON.stringify({
              ai_need: decision.collected.need,
              ai_product: decision.collected.product,
            }),
          ]
        )
      ).rows[0].id;
    else
      await client.query(
        `UPDATE contacts SET display_name=CASE WHEN ($2::text IS NOT NULL AND (display_name=phone OR display_name LIKE '%@%')) THEN $2 ELSE display_name END,
      cnpj=coalesce(cnpj,$3),raw_data=coalesce(raw_data,'{}'::jsonb)||$4::jsonb,updated_at=now() WHERE id=$1`,
        [
          contactId,
          decision.collected.name || null,
          cnpj,
          JSON.stringify({
            ai_need: decision.collected.need,
            ai_product: decision.collected.product,
          }),
        ]
      );
    let opportunity = (
      await client.query(
        `SELECT * FROM crm_opportunities WHERE conversation_id=$1 AND status='open' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
        [conversationId]
      )
    ).rows[0];
    if (!opportunity)
      opportunity = (
        await client.query(
          `SELECT * FROM crm_opportunities WHERE contact_id=$1 AND status='open' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
          [contactId]
        )
      ).rows[0];
    if (opportunity) {
      const stage = (
        await client.query(
          `SELECT s.id FROM crm_pipeline_stages s JOIN crm_pipelines p ON p.id=s.pipeline_id WHERE p.kind='lead' ORDER BY CASE
        WHEN $1='novo' AND s.position=1 THEN 0 WHEN $1='qualificando' AND lower(s.name) LIKE 'qualifica%' THEN 0
        WHEN $1='cotacao' AND (lower(s.name) LIKE 'cota%' OR lower(s.name) LIKE 'orça%') THEN 0
        WHEN $1='negociacao' AND lower(s.name) LIKE 'negocia%' THEN 0 WHEN $1='ganho' AND lower(s.name)='ganho' THEN 0
        WHEN $1='perdido' AND lower(s.name) IN ('perda','perdido') THEN 0 ELSE 10+s.position END LIMIT 1`,
          [decision.leadStage]
        )
      ).rows[0];
      if (!stage) throw new Error("Funil comercial não configurado");
      opportunity = (
        await client.query(
          `UPDATE crm_opportunities SET conversation_id=$2,contact_id=$3,stage_id=$4,next_action=$5,source=coalesce(source,'ai_triage'),updated_at=now() WHERE id=$1 RETURNING *`,
          [
            opportunity.id,
            conversationId,
            contactId,
            stage.id,
            decision.collected.need || decision.reply.slice(0, 500),
          ]
        )
      ).rows[0];
    }
    const agentType = escalated ? "specialist" : "triage";
    const specialistProvider = await specialistRuntime();
    const runtimeAgent =
      agentType === "specialist"
        ? specialistProvider
        : { provider: "Groq", model: ENV.groqModel };
    const saved = (
      await client.query(
        `INSERT INTO crm_ai_decisions(conversation_id,contact_id,opportunity_id,agent_type,intent,lead_stage,confidence,collected,input_message,context_snapshot,response_text,reason,escalated,provider,model,actor,source_message_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id,created_at`,
        [
          conversationId,
          contactId,
          opportunity?.id ?? null,
          agentType,
          decision.intent,
          decision.leadStage,
          decision.confidence,
          JSON.stringify(decision.collected),
          latestInbound.body,
          JSON.stringify(contextSnapshot),
          decision.reply,
          decision.reason,
          escalated,
          runtimeAgent.provider,
          runtimeAgent.model,
          actor,
          sourceMessageId ?? null,
        ]
      )
    ).rows[0];
    await client.query(
      "UPDATE crm_conversations SET ai_last_decision_at=now() WHERE id=$1",
      [conversationId]
    );
    await client.query("COMMIT");
    return {
      ...decision,
      escalated,
      decisionId: saved.id,
      contactId,
      opportunityId: opportunity.id,
      createdAt: saved.created_at,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listAIDecisions(conversationId?: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const result = await pool.query(
    `SELECT d.id,d.conversation_id AS "conversationId",d.agent_type AS "agentType",d.intent,d.lead_stage AS "leadStage",d.confidence,d.collected,d.response_text AS "responseText",d.reason,d.escalated,d.provider,d.model,d.actor,d.created_at AS "createdAt",c.display_name AS "conversationName"
    FROM crm_ai_decisions d LEFT JOIN crm_conversations c ON c.id=d.conversation_id ${conversationId ? "WHERE d.conversation_id=$1" : ""} ORDER BY d.created_at DESC LIMIT 200`,
    conversationId ? [conversationId] : []
  );
  return result.rows;
}

export async function setConversationAIMode(
  conversationId: string,
  mode: "assist" | "manual",
  actor: string
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  const result = await pool.query(
    `UPDATE crm_conversations SET ai_mode=$2,assigned_to=CASE WHEN $2='manual' THEN $3 ELSE assigned_to END WHERE id=$1 RETURNING id,ai_mode AS "aiMode",assigned_to AS "assignedTo"`,
    [conversationId, mode, actor]
  );
  if (!result.rows[0]) throw new Error("Conversa não encontrada");
  return result.rows[0];
}

export async function activatePublishedAgent(
  conversationId: string,
  externalKey: string,
  phone: string,
  inboundText: string,
  sourceMessageId: string
) {
  const pool = await getPool();
  if (!pool) return { activated: false };
  const organization = await getDefaultOrganization();
  const activation = (await pool.query(
    `SELECT a.id,a.activation FROM crm_ai_agents a
     JOIN crm_conversations c ON c.id=$1
     WHERE a.status='published' AND a.enabled=true AND a.agent_type='triage'
       AND a.organization_id=$2
       AND a.activation->>'newMessage'='true'
       AND c.ai_mode='assist'
     ORDER BY a.updated_at DESC LIMIT 1`,
    [conversationId, organization.id]
  )).rows[0];
  if (!activation) return { activated: false };
  const duplicate = (await pool.query(
    `SELECT id FROM crm_ai_decisions WHERE conversation_id=$1 AND source_message_id=$2 LIMIT 1`,
    [conversationId, sourceMessageId]
  )).rows[0];
  if (duplicate) return { activated: false, duplicate: true };
  const configuredMaxReplies = Number(activation.activation?.maxReplies);
  const maxReplies = Number.isFinite(configuredMaxReplies) && configuredMaxReplies > 0
    ? Math.min(50, Math.trunc(configuredMaxReplies))
    : 12;
  const recentReplies = Number((await pool.query(
    `SELECT count(*)::int AS count FROM crm_ai_decisions
     WHERE conversation_id=$1 AND actor='agent:auto' AND created_at>now()-interval '24 hours' AND trim(response_text)<>''
     `,
    [conversationId]
  )).rows[0]?.count || 0);
  if (recentReplies >= maxReplies)
  {
    await pool.query(
      `UPDATE crm_conversations SET ai_mode='manual' WHERE id=$1`,
      [conversationId]
    );
    return { activated: false, limitReached: true, handedOff: true };
  }
  const decision = await processConversationWithAI(conversationId, "agent:auto", sourceMessageId);
  if (!decision.reply?.trim()) return { activated: true, sent: false };
  const result: any = await evolutionApi.sendText(phone, decision.reply.trim());
  const externalId = result?.key?.id ?? result?.data?.key?.id ?? `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await pool.query(
    `INSERT INTO crm_messages(external_id,external_key,direction,body,raw_data,message_type)
     VALUES($1,$2,'outbound',$3,$4,'text') ON CONFLICT(external_id) DO NOTHING`,
    [externalId, externalKey, decision.reply.trim(), JSON.stringify({ source: "ai-agent", decisionId: decision.decisionId })]
  );
  await pool.query(
    `UPDATE crm_conversations SET last_message_at=now(),last_message_text=$2,first_responded_at=coalesce(first_responded_at,now()),waiting_since=null WHERE id=$1`,
    [conversationId, decision.reply.trim()]
  );
  return { activated: true, sent: true, decisionId: decision.decisionId };
}
