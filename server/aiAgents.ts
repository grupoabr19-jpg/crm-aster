import { createHash } from "node:crypto";
import { ENV } from "./_core/env";
import { getDefaultOrganization, getPool } from "./db";
import { runtimeAICredential } from "./serviceAdministration";
import { evolutionApi } from "./evolution";
import { finishAIMessageRun, reserveAIMessageRun, sendAIReplyIfAuthorized, setConversationAutomationState } from "./aiAuthorization";
import { cityKey } from "./territorySync";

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
  collected: {
    name?: string;
    cnpj?: string;
    need?: string;
    product?: string;
    city?: string;
    state?: string;
    purchaseVolume?: string;
    purchaseTiming?: string;
    customerType?: string;
    deliveryCityConfirmed?: boolean;
    qualificationReady?: boolean;
    callbackAt?: string;
  };
  reply: string;
  reason: string;
}

const TRIAGE_SYSTEM = `Você é um consultor comercial atencioso do Grupo ABR. Converse com naturalidade, demonstre que entendeu a resposta do cliente e faça perguntas úteis sem soar como formulário ou interrogatório. Seu objetivo é entender bem a oportunidade antes de encaminhar: nome, empresa/CNPJ quando disponível, cidade e UF, produto ou necessidade, aplicação/uso, volume aproximado e quando pretende comprar. Não peça informação que já esteja no histórico, CRM ou previouslyCollected; CNPJ e volume podem ficar sem resposta se o cliente não souber ou não quiser informar. Faça uma pergunta por vez (no máximo duas que sejam diretamente relacionadas), explique brevemente por que pergunta quando isso ajudar e reconheça o que o cliente acabou de contar.

Marque collected.qualificationReady=true somente quando tiver produto/necessidade, cidade e UF, e já tiver tentado entender aplicação e prazo/urgência; volume e identificação da empresa devem ser coletados quando o cliente puder informar. Antes desse ponto, continue conversando e não diga que encaminhou nem que agendou. Quando estiver pronto, indique se o cliente prefere falar com vendedor agora ou combinar retorno; só preencha callbackAt após confirmação explícita de data e horário futuros. A transferência para vendedor só será tentada pelo sistema depois que qualificationReady=true e cidade/UF estiverem identificadas.

Não informe preços, descontos, frete ou valores. Não dê orientação arquitetônica, de engenharia, dimensionamento ou instalação; esclareça o limite com educação e ofereça encaminhamento ao vendedor. Responda SOMENTE JSON válido com: route (triage ou specialist), intent, leadStage (novo, qualificando, cotacao, negociacao, ganho ou perdido), confidence (0 a 1), collected (name, cnpj, need, product, city, state, purchaseVolume, purchaseTiming, customerType, qualificationReady, callbackAt), reply e reason. Use specialist somente para pergunta técnica complexa, cotação detalhada ou operação que exija múltiplas consultas/ferramentas.

Antes de responder, confira todo o histórico da conversa, os dados do CRM e previouslyCollected. Preserve os dados já informados. Uma resposta curta do cliente pode responder à pergunta imediatamente anterior. Nunca pergunte novamente um dado que já esteja no histórico, no CRM ou em previouslyCollected; em especial, não peça cidade/UF novamente quando já estiverem disponíveis. Pergunte somente o próximo dado realmente ausente e mantenha os campos coletados anteriores no JSON.`;
const ABRAAO_FIXED_RULES = `REGRAS FIXAS E OBRIGATORIAS DO ATENDIMENTO (prevalecem sobre objetivo, instrucoes, personalidade, habilidades e fluxos configuraveis):
- Na primeira resposta automatica da conversa, apresente-se: "Sou Abraao, atendente inteligente do Grupo ABR".
- Antes de transferir, qualifique e registre no CRM: nome pelo qual o cliente quer ser chamado; materiais/produtos que deseja orcar; cidade e UF onde o material sera entregue. deliveryCityConfirmed so pode ser true quando o cliente informar ou confirmar explicitamente cidade e UF de entrega. A cidade cadastral sem confirmacao de entrega nao conta.
- Pergunte uma informacao obrigatoria por vez, com cordialidade. Nao declare qualificacao concluida nem transfira enquanto faltar nome, material/produto ou local de entrega confirmado.
- Quando os tres dados estiverem coletados, informe antes de rotear que vai encaminhar o atendimento ao vendedor responsavel pela regiao e agradeca o contato na mesma mensagem. O sistema so efetiva a transferencia depois de enviar essa mensagem.
- Se nao houver vendedor disponivel, informe que a conversa ficara na fila Comercial e agradeca; nao encerre a conversa nem desligue a IA.
- O telefone recebido pelo WhatsApp deve permanecer vinculado ao contato do CRM e ao card da oportunidade. Nao invente telefone, nome, cidade, vendedor ou disponibilidade.
- Temperamento, ritmo e tamanho da resposta sao preferencias de estilo; nunca podem remover ou contrariar estas regras fixas.
Responda em portugues brasileiro, de forma acolhedora e natural. Mantenha os campos coletados anteriores e devolva deliveryCityConfirmed junto dos demais campos collected.`;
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
    fallback === TRIAGE_SYSTEM ? ABRAAO_FIXED_RULES : "",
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

async function configuredAgent(type: AgentRoute, fallback: string, agentId?: string) {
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
      FROM crm_ai_agents a WHERE a.agent_type=$1 AND a.organization_id=$2 AND a.status='published' AND ($3::uuid IS NULL OR a.id=$3::uuid) ORDER BY a.updated_at DESC LIMIT 1`,
    [type, organization.id, agentId || null]
  );
  const a = r.rows[0];
  if (!a && agentId) throw new Error("Agente atribuído indisponível");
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
  context?: string,
  agentId?: string
): Promise<AgentDecision> {
  const config = await configuredAgent("triage", TRIAGE_SYSTEM, agentId);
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
    `${config.system}\n\nNunca diga que um retorno foi agendado. Só preencha collected.callbackAt quando o cliente confirmar explicitamente uma data e horário futuros, em ISO 8601 com fuso America/Sao_Paulo. Se a preferência estiver vaga, pergunte data e horário.`,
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
      city: cleanCollected(collected.city, 200),
      state: cleanCollected(collected.state, 2)?.toUpperCase(),
      purchaseVolume: cleanCollected(collected.purchaseVolume, 300),
      purchaseTiming: cleanCollected(collected.purchaseTiming, 300),
      customerType: cleanCollected(collected.customerType, 200),
      deliveryCityConfirmed: collected.deliveryCityConfirmed === true,
      qualificationReady: collected.qualificationReady === true,
      callbackAt: cleanCallbackAt(collected.callbackAt),
    },
    reply: String(raw.reply || "").slice(0, 4000),
    reason: String(raw.reason || "").slice(0, 2000),
  };
}

function cleanCollected(value: unknown, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  return text ? text.slice(0, max) : undefined;
}

function usableContactName(value: unknown) {
  const name = cleanCollected(value, 200);
  if (!name || /^(?:cliente|contato|desconhecido|unknown)$/i.test(name)) return undefined;
  const digits = name.replace(/\D/g, "");
  return digits.length >= 7 && digits.length / name.length >= 0.65 ? undefined : name;
}

export function isSalesLeadQualified(collected: AgentDecision["collected"]) {
  return Boolean(
    usableContactName(collected.name) &&
    cleanCollected(collected.product || collected.need, 500) &&
    collected.deliveryCityConfirmed === true &&
    cleanCollected(collected.city, 200) &&
    /^[A-Z]{2}$/.test(String(collected.state || "").toUpperCase()),
  );
}

function nextSalesQualificationQuestion(collected: AgentDecision["collected"]) {
  if (!usableContactName(collected.name)) return "Para eu registrar seu atendimento, como posso te chamar?";
  if (!collected.deliveryCityConfirmed || !cleanCollected(collected.city, 200) || !/^[A-Z]{2}$/.test(String(collected.state || "").toUpperCase()))
    return "Em qual cidade e estado será a entrega do material?";
  if (!cleanCollected(collected.product || collected.need, 500))
    return "Quais materiais você gostaria de orçar?";
  return "";
}

function cleanCallbackAt(value: unknown) {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value.trim())) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function salesAgentReply(input: string, reply: string, strict: boolean, hasOrigin = false): string {
  if (!strict) return reply;
  const location = hasOrigin ? "Vou encaminhar sua solicitação ao atendimento comercial." : "Qual é sua cidade e UF?";
  if (/\b(pre[cç]o|valor|or[cç]amento|cota[cç][aã]o|desconto|quanto custa|frete)\b/i.test(input))
    return `Um vendedor pode confirmar preços e condições comerciais. ${location}`;
  if (/\b(dimensionamento|dimensionar|c[aá]lculo|calcular|engenharia|arquitetura|projeto estrutural|qual espessura|qual v[aã]o|suporta quant|carga m[aá]xima)\b/i.test(input))
    return `A equipe técnica pode orientar sua aplicação com segurança. ${location}`;
  if (/R\s*\$\s*\d|\b\d+(?:[,.]\d+)?\s*(?:reais|BRL|por\s*(?:kg|m2|m²|unidade))\b/i.test(reply))
    return `Um vendedor pode confirmar preços e condições comerciais. ${location}`;
  if (/\b(?:use|utilize|recomendo|indico|especifique)\b.{0,60}\b(?:mm|espessura|v[aã]o|carga|inclina[cç][aã]o)\b/i.test(reply))
    return `A equipe técnica pode orientar sua aplicação com segurança. ${location}`;
  return reply;
}

function normalizedName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();
}

type HandoffUser = {
  name: string | null;
  email: string;
  availability_status: string;
  last_seen_at: Date | string | null;
  department_id?: string;
  department_name?: string;
};

export function chooseSalesHandoffTarget(
  territorialUser: HandoffUser | undefined,
  fallbackUsers: HandoffUser[],
  now = Date.now(),
) {
  const isOnline = (user: HandoffUser) => Boolean(user.last_seen_at && new Date(user.last_seen_at).getTime() >= now - 120_000);
  const territorialAvailable = Boolean(territorialUser && territorialUser.availability_status === "available" && isOnline(territorialUser));
  const fallback = fallbackUsers.find(user => user.availability_status === "available" && isOnline(user));
  const assigned = territorialAvailable ? territorialUser : fallback;
  const availabilityAtTransfer = !territorialUser
    ? "unmapped"
    : !isOnline(territorialUser)
      ? "offline"
      : territorialUser.availability_status;
  return {
    assigned,
    territorialAvailable,
    availabilityAtTransfer,
    transferKind: territorialAvailable ? "territorial" as const : "contingency" as const,
    transferResult: assigned ? "assigned" as const : "queued" as const,
  };
}

export function isWithinBusinessHours(date: Date, timezone: string, schedule: Record<string, any>) {
  if (!Number.isFinite(date.getTime())) return false;
  const aliases: Record<string, string[]> = {
    sun: ["sun", "sunday", "domingo"], mon: ["mon", "monday", "segunda"],
    tue: ["tue", "tuesday", "terca", "terça"], wed: ["wed", "wednesday", "quarta"],
    thu: ["thu", "thursday", "quinta"], fri: ["fri", "friday", "sexta"],
    sat: ["sat", "saturday", "sabado", "sábado"],
  };
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const day = String(values.weekday || "").toLowerCase().slice(0, 3);
    const rule = Object.entries(schedule).find(([key]) => aliases[day]?.includes(key.toLowerCase()))?.[1];
    if (!rule || rule.active === false || rule.enabled === false) return false;
    const start = String(rule.start || rule.from || "");
    const end = String(rule.end || rule.to || "");
    const current = `${values.hour === "24" ? "00" : values.hour}:${values.minute}`;
    if (![start, end].every(value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value))) return false;
    return start <= end ? current >= start && current <= end : current >= start || current <= end;
  } catch {
    return false;
  }
}

async function resolveSalesHandoff(pool: NonNullable<Awaited<ReturnType<typeof getPool>>>, city: string, state: string, channel: string | null) {
  const matches = (await pool.query(
    `SELECT r.id,r.seller_name,r.channel FROM commercial_region_cities rc
     JOIN commercial_regions r ON r.id=rc.region_id
     WHERE r.active=true AND rc.coverage_type='current' AND rc.city_key=$1 AND rc.state=$2
       AND ($3::text IS NULL OR r.channel=$3)
     ORDER BY CASE WHEN r.channel='retail' THEN 0 ELSE 1 END,r.name`,
    [cityKey(city), state.toUpperCase(), channel || null]
  )).rows;
  const sellers: string[] = [...new Set<string>(matches.map((row: { seller_name?: string }) => String(row.seller_name || "").trim()).filter(Boolean))];
  const users: HandoffUser[] = (await pool.query(
    "SELECT name,email,availability_status,last_seen_at FROM users WHERE active=true AND email IS NOT NULL",
  )).rows;
  const territorialSeller = sellers.length === 1 ? sellers[0] : null;
  const territorialUser = territorialSeller
    ? users.find(user => normalizedName(String(user.name || "")) === normalizedName(territorialSeller))
    : undefined;
  const department = (await pool.query(
    "SELECT id,name FROM crm_departments WHERE active=true AND lower(name) IN ('comercial','geral') ORDER BY CASE WHEN lower(name)='comercial' THEN 0 ELSE 1 END LIMIT 1"
  )).rows[0];
  let fallback: HandoffUser | undefined;
  if (!(territorialUser?.availability_status === "available" && territorialUser.last_seen_at && new Date(territorialUser.last_seen_at).getTime() >= Date.now() - 120_000) && department?.id) {
    fallback = (await pool.query(
      `SELECT u.name,u.email,u.availability_status,u.last_seen_at,dm.department_id,d.name AS department_name FROM users u
       JOIN crm_department_members dm ON dm.user_id=u.id AND dm.department_id=$1
       JOIN crm_departments d ON d.id=dm.department_id AND d.active=true
       WHERE u.active=true AND u.role='operator' AND u.availability_status='available'
         AND u.last_seen_at >= now()-interval '2 minutes'
         AND ($2::text IS NULL OR lower(u.email)<>lower($2))
       ORDER BY (SELECT count(*) FROM crm_conversations c WHERE lower(c.assigned_to)=lower(u.email) AND c.status IN ('open','waiting')) ASC,
         u.last_signed_in ASC,u.id LIMIT 1`,
      [department.id, territorialUser?.email ?? null],
    )).rows[0];
  }
  if (!(territorialUser?.availability_status === "available" && territorialUser.last_seen_at && new Date(territorialUser.last_seen_at).getTime() >= Date.now() - 120_000) && !fallback) {
    fallback = (await pool.query(
      `SELECT u.name,u.email,u.availability_status,u.last_seen_at,dm.department_id,d.name AS department_name FROM users u
       JOIN crm_department_members dm ON dm.user_id=u.id
       JOIN crm_departments d ON d.id=dm.department_id AND d.active=true
       WHERE u.active=true AND u.role='operator' AND u.availability_status='available'
         AND u.last_seen_at >= now()-interval '2 minutes'
         AND ($1::text IS NULL OR lower(u.email)<>lower($1))
       ORDER BY CASE WHEN lower(d.name)='comercial' THEN 0 ELSE 1 END,
         (SELECT count(*) FROM crm_conversations c WHERE lower(c.assigned_to)=lower(u.email) AND c.status IN ('open','waiting')) ASC,
         u.last_signed_in ASC,u.id LIMIT 1`,
      [territorialUser?.email ?? null],
    )).rows[0];
  }
  const route = chooseSalesHandoffTarget(territorialUser, fallback ? [fallback] : []);
  const assignedUser = route.assigned;
  return {
    sellerName: assignedUser?.name ?? territorialSeller,
    territorialSeller,
    territorialSellerEmail: territorialUser?.email ?? null,
    regionName: sellers.length === 1 ? String(matches[0]?.name ?? "") : null,
    assignedSellerName: assignedUser?.name ?? null,
    assignedDepartmentName: "department_name" in (assignedUser ?? {})
      ? (assignedUser as typeof fallback)?.department_name ?? null
      : department?.name ?? null,
    assignedTo: assignedUser?.email ?? null,
    departmentId: assignedUser && "department_id" in assignedUser
      ? assignedUser.department_id
      : department?.id ?? null,
    availabilityAtTransfer: route.availabilityAtTransfer,
    transferKind: route.transferKind,
    transferResult: route.transferResult,
  };
}

export function mergeCollected(
  previous: AgentDecision["collected"],
  current: AgentDecision["collected"]
): AgentDecision["collected"] {
  return {
    name: current.name || previous.name,
    cnpj: current.cnpj || previous.cnpj,
    need: current.need || previous.need,
    product: current.product || previous.product,
    city: current.city || previous.city,
    state: current.state || previous.state,
    purchaseVolume: current.purchaseVolume || previous.purchaseVolume,
    purchaseTiming: current.purchaseTiming || previous.purchaseTiming,
    customerType: current.customerType || previous.customerType,
    deliveryCityConfirmed: current.deliveryCityConfirmed === true || previous.deliveryCityConfirmed === true,
    qualificationReady: current.qualificationReady || previous.qualificationReady,
    callbackAt: current.callbackAt,
  };
}

export async function processConversationWithAI(
  conversationId: string,
  actor: string,
  sourceMessageId?: string,
  agentId?: string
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
      `SELECT direction,body,created_at FROM crm_messages
       WHERE evolution_instance_name=$1 AND external_key=$2 AND trim(body)<>''
         AND ($3::text IS NULL OR external_id=$3)
       ORDER BY created_at DESC LIMIT 20`,
      [conversation.evolution_instance_name, conversation.external_key, sourceMessageId ?? null]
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
          `SELECT id,display_name,legal_name,cnpj,phone,email,city,state,sales_channel,owner_name,last_purchase_at,status FROM contacts WHERE id=$1`,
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
  const previousDecisions: Array<{ collected: unknown }> = (
    await pool.query(
      `SELECT collected FROM crm_ai_decisions
       WHERE conversation_id=$1 AND collected IS NOT NULL
       ORDER BY created_at DESC LIMIT 12`,
      [conversationId]
    )
  ).rows;
  const previouslyCollected = previousDecisions
    .reverse()
    .reduce(
      (collected: AgentDecision["collected"], row: { collected: unknown }) =>
        mergeCollected(
          collected,
          normalizeAgentDecision({ collected: row.collected }).collected
        ),
      {
        // Endereco cadastral nao comprova o local de entrega informado pelo cliente.
      }
    );
  const contextSnapshot = {
    contact,
    products,
    orders,
    previouslyCollected,
    currentTime: new Date().toISOString(),
    timeZone: "America/Sao_Paulo",
    conversation: messages.slice(-12),
  };
  const context = JSON.stringify(contextSnapshot).slice(0, 12_000);
  const decision = await triageLead(String(latestInbound.body), context, agentId);
  decision.collected = mergeCollected(previouslyCollected, decision.collected);
  // Para agentes atribuidos como triagem, qualificar e encaminhar sao regras fixas;
  // nao podem ser desativadas por uma preferencia editavel do agente.
  const strictSalesAgent = Boolean(agentId);
  decision.collected.name = usableContactName(decision.collected.name) || usableContactName(contact?.display_name);
  decision.collected.qualificationReady = isSalesLeadQualified(decision.collected);
  if (!decision.collected.qualificationReady) decision.leadStage = "qualificando";
  const escalated = !strictSalesAgent && shouldEscalate(decision);
  if (escalated)
    decision.reply = await specialistReply(String(latestInbound.body), context);
  decision.reply = salesAgentReply(String(latestInbound.body), decision.reply, strictSalesAgent,
    decision.collected.qualificationReady === true);
  if (strictSalesAgent) {
    const firstReply = previousDecisions.length === 0;
    const greeting = "Ol\u00e1! Sou Abra\u00e3o, atendente inteligente do Grupo ABR.";
    if (!decision.collected.qualificationReady) {
      decision.reply = `${firstReply ? `${greeting} ` : "Obrigado por me contar. "}${nextSalesQualificationQuestion(decision.collected)}`;
    } else if (firstReply) {
      decision.reply = `${greeting} ${decision.reply}`;
    }
  }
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
          `INSERT INTO contacts(organization_id,display_name,legal_name,cnpj,phone,city,state,raw_data)
      VALUES($1,$2,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            organization.id,
            decision.collected.name ||
              conversation.display_name ||
              conversation.phone,
            cnpj,
            conversation.phone,
            null,
            null,
            JSON.stringify({
              ai_need: decision.collected.need,
              ai_product: decision.collected.product,
              ai_purchase_volume: decision.collected.purchaseVolume,
              ai_purchase_timing: decision.collected.purchaseTiming,
              ai_customer_type: decision.collected.customerType,
              ai_city: decision.collected.city,
              ai_state: decision.collected.state,
              ai_delivery_city_confirmed: decision.collected.deliveryCityConfirmed === true,
            }),
          ]
        )
      ).rows[0].id;
    else
      await client.query(
        `UPDATE contacts SET display_name=CASE WHEN ($2::text IS NOT NULL AND (display_name=phone OR display_name LIKE '%@%')) THEN $2 ELSE display_name END,
      cnpj=coalesce(cnpj,$3),
      raw_data=coalesce(raw_data,'{}'::jsonb)||$4::jsonb,updated_at=now() WHERE id=$1`,
        [
          contactId,
          decision.collected.name || null,
          cnpj,
          JSON.stringify({
            ai_need: decision.collected.need,
            ai_product: decision.collected.product,
            ai_purchase_volume: decision.collected.purchaseVolume,
            ai_purchase_timing: decision.collected.purchaseTiming,
            ai_customer_type: decision.collected.customerType,
            ai_city: decision.collected.city,
            ai_state: decision.collected.state,
            ai_delivery_city_confirmed: decision.collected.deliveryCityConfirmed === true,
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
    if (strictSalesAgent && !opportunity) {
      opportunity = (await client.query(
        `INSERT INTO crm_opportunities(title,stage_id,pipeline_id,contact_id,conversation_id,next_action,source)
         SELECT $1,s.id,s.pipeline_id,$2,$3,$4,'ai_triage'
         FROM crm_pipeline_stages s JOIN crm_pipelines p ON p.id=s.pipeline_id
         WHERE p.kind='lead' AND s.position=1 ORDER BY p.id LIMIT 1 RETURNING *`,
        [`Orcamento - ${decision.collected.name || conversation.display_name || conversation.phone || "Novo contato"}`,
          contactId, conversationId,
          [decision.collected.product, decision.collected.need].filter(Boolean).join(" | ").slice(0, 500) || "Qualificacao inicial"],
      )).rows[0];
      if (!opportunity) throw new Error("Funil de leads nao configurado para criar o card da qualificacao.");
    }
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
            [decision.collected.product, decision.collected.need].filter(Boolean).join(" | ").slice(0, 500) || decision.reply.slice(0, 500),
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
      opportunityId: opportunity?.id ?? null,
      strictSalesAgent,
      salesChannel: contact?.sales_channel ?? null,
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
  actor: { id?: number; email?: string | null } = {},
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível");
  return setConversationAutomationState(pool, conversationId, mode === "assist" ? "ai_active" : "automation_paused", actor);
}

async function scheduleAIHandoffCallback(
  pool: NonNullable<Awaited<ReturnType<typeof getPool>>>,
  conversationId: string,
  dueAtRaw: string,
  decision: AgentDecision & { contactId?: string | null; opportunityId?: string | null },
  handoff: Awaited<ReturnType<typeof resolveSalesHandoff>>,
  activation: Record<string, any>,
) {
  const dueAt = new Date(dueAtRaw);
  if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) return { scheduled: false, reason: "invalid_time" };
  const organization = await getDefaultOrganization();
  const hours = (await pool.query(
    `SELECT timezone,schedule FROM crm_business_hours WHERE organization_id=$1 AND active=true ORDER BY updated_at DESC LIMIT 1`,
    [organization.id],
  )).rows[0];
  if (!hours || !isWithinBusinessHours(dueAt, hours.timezone || "America/Sao_Paulo", hours.schedule || {}))
    return { scheduled: false, reason: hours ? "outside_hours" : "hours_unconfigured" };
  const existing = (await pool.query(
    `SELECT id FROM crm_tasks WHERE conversation_id=$1 AND due_at=$2 AND status='pending' LIMIT 1`,
    [conversationId, dueAt],
  )).rows[0];
  if (existing) return { scheduled: true, duplicate: true, dueAt };
  const title = `Retorno comercial · ${decision.collected.need || decision.intent}`.slice(0, 200);
  const summary = [decision.intent, decision.collected.need, decision.collected.product]
    .filter(Boolean).join(" · ").slice(0, 2000);
  const conversationSummary = (await pool.query(
    `SELECT string_agg(recent.direction||': '||recent.body,E'\\n' ORDER BY recent.created_at) AS summary
     FROM (SELECT direction,body,created_at FROM crm_messages
       WHERE evolution_instance_name=$1 AND external_key=$2 AND trim(coalesce(body,''))<>''
       ORDER BY created_at DESC LIMIT 20) recent`,
    [activation.evolution_instance_name, activation.external_key],
  )).rows[0]?.summary;
  const task = (await pool.query(
    `INSERT INTO crm_tasks(conversation_id,opportunity_id,contact_id,title,due_at,status,assigned_to,created_by,
       region_name,responsible_seller,handled_by,department_id,contact_phone,contact_city,business_reason,business_need,conversation_summary)
     VALUES($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9,NULL,$10,$11,$12,$13,$14,$15)
     RETURNING id`,
    [conversationId, decision.opportunityId ?? null, decision.contactId ?? null, title, dueAt,
      handoff.territorialSellerEmail, activation.owner_user_id ?? null, handoff.regionName,
      handoff.territorialSeller, handoff.departmentId, activation.phone ?? null,
      decision.collected.city ?? null, decision.intent, decision.collected.need ?? null, conversationSummary || summary],
  )).rows[0];
  return { scheduled: Boolean(task?.id), dueAt };
}

export async function activatePublishedAgent(
  conversationId: string,
  instanceName: string,
  externalKey: string,
  phone: string,
  inboundText: string,
  sourceMessageId: string
) {
  const pool = await getPool();
  if (!pool) return { activated: false };
  const organization = await getDefaultOrganization();
  const activation = (await pool.query(
    `SELECT a.id,a.activation,c.evolution_owner_user_id AS owner_user_id,c.phone,
       c.evolution_instance_name,c.external_key,c.automation_version
     FROM crm_ai_agents a
     JOIN crm_conversations c ON c.id=$1
     JOIN crm_ai_profile_assignments assignment ON assignment.user_id=c.evolution_owner_user_id
       AND assignment.agent_id=a.id AND assignment.enabled=true
     WHERE a.status='published' AND a.enabled=true AND a.agent_type='triage'
       AND a.organization_id=$2
       AND a.activation->>'newMessage'='true'
       AND c.ai_mode='assist'
       AND c.automation_authorized=true AND c.automation_state='ai_active'
       AND c.conversation_type='individual' AND c.status<>'closed'
     ORDER BY a.updated_at DESC LIMIT 1`,
    [conversationId, organization.id]
  )).rows[0];
  if (!activation) return { activated: false };
  const duplicate = (await pool.query(
    `SELECT id FROM crm_ai_decisions WHERE conversation_id=$1 AND source_message_id=$2 LIMIT 1`,
    [conversationId, sourceMessageId]
  )).rows[0];
  if (duplicate) return { activated: false, duplicate: true };
  const reservation = await reserveAIMessageRun(pool, {
    conversationId, instanceName, sourceMessageId, expectedVersion: Number(activation.automation_version),
  });
  if (!reservation.reserved) return { activated: false, duplicate: reservation.reason === "duplicate", reason: reservation.reason };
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
    await finishAIMessageRun(pool, reservation.runId!, "canceled", "daily_reply_limit");
    return { activated: false, limitReached: true, handedOff: false };
  }
  let decision: Awaited<ReturnType<typeof processConversationWithAI>>;
  try {
    decision = await processConversationWithAI(conversationId, "agent:auto", sourceMessageId, activation.id);
  } catch (error) {
    await finishAIMessageRun(pool, reservation.runId!, "failed", "model_or_decision_processing_failed");
    throw error;
  }
  if (!decision.reply?.trim()) {
    await finishAIMessageRun(pool, reservation.runId!, "failed", "empty_reply");
    return { activated: true, sent: false };
  }
  const city = decision.collected.city?.trim();
  const state = decision.collected.state?.trim().toUpperCase();
  let handoff: Awaited<ReturnType<typeof resolveSalesHandoff>> | null = null;
  if (decision.strictSalesAgent && decision.collected.qualificationReady && city && /^[A-Z]{2}$/.test(state || "")) {
    try {
      handoff = await resolveSalesHandoff(pool, city, state!, ["retail", "wholesale"].includes(decision.salesChannel) ? decision.salesChannel : null);
    } catch (error) {
      console.error("[AI handoff] territorial lookup failed; preserving AI response", error);
    }
  }
  let reply = decision.reply.trim();
  if (decision.strictSalesAgent && decision.collected.qualificationReady) {
    if (handoff?.assignedTo) {
      const region = handoff.regionName || city;
      reply += `\n\nObrigado pelo contato! Vou encaminhar seu atendimento para ${handoff.transferKind === "territorial" ? `o vendedor ${handoff.assignedSellerName}, responsavel pela regiao ${region}` : `${handoff.assignedSellerName}, da equipe ${handoff.assignedDepartmentName || "Comercial"}, enquanto o vendedor da regiao ${region} estiver indisponivel`} (${city}/${state}).`;
    } else {
      reply += `\n\nObrigado pelo contato! ${handoff ? `Ainda nao ha um vendedor disponivel para a regiao ${city}/${state}. Vou deixar sua conversa na fila Comercial e continuar ajudando por aqui ate um vendedor assumir.` : `Nao consegui confirmar o vendedor da regiao ${city}/${state} agora. Vou manter sua conversa na fila Comercial e continuar ajudando por aqui ate um vendedor assumir.`}`;
    }
  }
  if (handoff && !handoff.assignedTo) {
    if (decision.collected.callbackAt) {
      let callback: Awaited<ReturnType<typeof scheduleAIHandoffCallback>>;
      try {
        callback = await scheduleAIHandoffCallback(pool, conversationId, decision.collected.callbackAt, decision, handoff, activation);
      } catch (error) {
        console.error("[AI handoff] callback persistence failed; preserving AI response", error);
        callback = { scheduled: false, reason: "persistence_error" };
      }
      if (callback.scheduled && callback.dueAt) {
        reply += `\n\nRetorno agendado para ${new Date(callback.dueAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`;
      } else {
        reply += callback.reason === "outside_hours"
          ? "\n\nAinda não agendei o retorno: esse horário está fora do expediente cadastrado. Qual outro dia e horário dentro do nosso expediente funciona melhor?"
          : callback.reason === "hours_unconfigured"
            ? "\n\nAinda não agendei o retorno porque o expediente comercial não está configurado no CRM. Qual outro dia e horário funciona melhor para que a equipe confirme?"
            : "\n\nAinda não consegui confirmar o agendamento. Qual dia e horário dentro do expediente comercial funciona melhor para que a equipe retorne?";
      }
    } else if (!/\b(hor[aá]rio|data|retorno|consultor)\b/i.test(reply)) {
      reply += "\n\nQual dia e horário dentro do expediente comercial funciona melhor para um consultor falar com você?";
    }
  }
  const guardedSend = await sendAIReplyIfAuthorized(pool, {
    conversationId, instanceName, sourceMessageId,
    expectedVersion: Number(activation.automation_version), runId: reservation.runId!,
    sendAndPersist: async () => {
      await pool.query(
        `INSERT INTO crm_ai_outbound_intents(conversation_id,instance_name,external_key,recipient_phone,source_message_id,body_hash)
         VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(instance_name,source_message_id) DO UPDATE SET
         status='sending',body_hash=excluded.body_hash,recipient_phone=excluded.recipient_phone,updated_at=now()`,
        [conversationId, instanceName, externalKey, phone, sourceMessageId, createHash("sha256").update(reply).digest("hex")],
      );
      try {
        const sent = await evolutionApi.sendText(instanceName, phone, reply) as Record<string, any>;
        const id = sent?.key?.id ?? sent?.data?.key?.id ?? sent?.message?.key?.id ?? null;
        await pool.query(
          `UPDATE crm_ai_outbound_intents SET status=CASE WHEN status='observed' THEN status ELSE 'sent' END,
           external_id=coalesce($2,external_id),updated_at=now() WHERE instance_name=$1 AND source_message_id=$3`,
          [instanceName, id, sourceMessageId],
        );
        return sent;
      } catch (error) {
        await pool.query(
          `UPDATE crm_ai_outbound_intents SET status='failed',updated_at=now() WHERE instance_name=$1 AND source_message_id=$2`,
          [instanceName, sourceMessageId],
        );
        throw error;
      }
    },
  });
  if (!guardedSend.sent) return { activated: true, sent: false, canceled: true, reason: guardedSend.reason };
  const result: any = guardedSend.value;
  const externalId = result?.key?.id ?? result?.data?.key?.id ?? `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await pool.query(
    `INSERT INTO crm_messages(evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type)
     VALUES($1,$2,$3,'outbound',$4,$5,'text')
     ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`,
    [instanceName, externalId, externalKey, reply, JSON.stringify({ source: "ai-agent", decisionId: decision.decisionId, handoff })]
  );
  const currentAssignee = handoff
    ? (await pool.query("SELECT assigned_to FROM crm_conversations WHERE id=$1", [conversationId])).rows[0]?.assigned_to ?? null
    : null;
  await pool.query(
    `UPDATE crm_conversations SET last_message_at=now(),last_message_text=$2,
     first_responded_at=coalesce(first_responded_at,now()),waiting_since=null,
     status=CASE WHEN $3::boolean THEN 'open' ELSE status END,
     last_status_changed_at=CASE WHEN $3::boolean THEN now() ELSE last_status_changed_at END,
     assigned_to=CASE WHEN $3::boolean THEN $4 ELSE assigned_to END,
     assigned_department_id=coalesce($5::uuid,assigned_department_id) WHERE id=$1`,
    [conversationId, reply, Boolean(handoff), handoff?.assignedTo ?? null, handoff?.departmentId ?? null]
  );
  if (handoff) {
    await pool.query(
      `INSERT INTO crm_conversation_transfers(conversation_id,from_assignee,to_assignee,department_id,reason,transferred_by,transfer_kind,territorial_assignee,availability_at_transfer,transfer_result)
       VALUES($1,$2,$3,$4,$5,'agent:auto',$6,$7,$8,$9)`,
      [conversationId, currentAssignee, handoff.assignedTo, handoff.departmentId, `Roteamento comercial: ${city}/${state}`, handoff.transferKind, handoff.territorialSeller, handoff.availabilityAtTransfer, handoff.transferResult],
    );
  }
  return { activated: true, sent: true, decisionId: decision.decisionId, handedOff: Boolean(handoff), assignedTo: handoff?.assignedTo ?? null };
}
