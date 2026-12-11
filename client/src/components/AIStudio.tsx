import { trpc } from "@/lib/trpc";
import {
  BookOpen,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Globe2,
  MessageCircle,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
  Workflow,
} from "lucide-react";
import { useEffect, useState } from "react";
import "../ai-studio.css";

const steps = [
  "Perfil",
  "Comportamento",
  "Conhecimento",
  "Habilidades",
  "Fluxo",
  "Teste e ativação",
];
const emptyAgent = {
  name: "",
  agentType: "triage",
  provider: "Groq",
  model: "openai/gpt-oss-20b",
  objective: "",
  description: "",
  instructions: "",
  knowledgeContext: "",
  temperature: 0.1,
  enabled: true,
  identity: { company: "Grupo ABR", language: "pt-BR", signConversation: true },
  behavior: {
    persona: "human",
    pace: "natural",
    tone: "professional",
    emoji: "discreet",
  },
  skills: [
    "qualify_lead",
    "lookup_customer",
    "create_opportunity",
    "handoff_human",
  ],
  conversationFlow: [],
  activation: { newMessage: true, maxReplies: 12 },
  status: "draft",
  knowledgeBaseIds: [],
};

export default function AIStudio() {
  const isAdmin = trpc.auth.me.useQuery().data?.role === "admin";
  const studio = trpc.ai.studio.useQuery();
  const providers = trpc.ai.providerStatus.useQuery();
  const [selected, setSelected] = useState<any | null>(null),
    [creating, setCreating] = useState(false);
  const remove = trpc.ai.deleteStudioAgent.useMutation({
    onSuccess: () => void studio.refetch(),
  });
  if (creating || selected)
    return (
      <AgentWizard
        initial={selected || emptyAgent}
        bases={studio.data?.knowledgeBases || []}
        onClose={() => {
          setSelected(null);
          setCreating(false);
          void studio.refetch();
        }}
      />
    );
  return (
    <div className="ai-studio-home">
      {isAdmin && <div className="ai-studio-actions">
        <button className="service-primary" onClick={() => setCreating(true)}>
          <Plus size={17} />
          Novo agente de IA
        </button>
      </div>}
      <div className="ai-provider-status">
        <span>
          Triagem: <strong>{providers.data?.triage.provider || "—"} · {providers.data?.triage.model || "verificando"}</strong>
          {" "}{providers.isLoading ? "Verificando credencial…" : providers.data?.triage.configured ? "· Pronta" : "· Sem credencial"}
        </span>
        <span>
          Especialista: <strong>{providers.data?.specialist.provider || "—"} · {providers.data?.specialist.model || "verificando"}</strong>
          {" "}{providers.data?.specialist.fallback ? "· Usa fallback de triagem" : providers.isLoading ? "· Verificando credencial…" : providers.data?.specialist.configured ? "· Pronto" : "· Sem credencial"}
        </span>
        {providers.error && <span role="alert">Falha ao consultar credenciais: {providers.error.message}</span>}
      </div>
      <div className="studio-card-grid">
        {studio.data?.agents.map((agent: any) => (
          <article key={agent.id}>
            <span className="studio-agent-icon">
              <Sparkles size={22} />
            </span>
            <div>
              <strong>{agent.name}</strong>
              <p>
                {agent.description || agent.objective || "Agente sem descrição"}
              </p>
              <small>
                {agent.provider} · {agent.model}
              </small>
            </div>
            <span className={`studio-status ${agent.status}`}>
              {agent.status === "published"
                ? "Publicado"
                : agent.status === "paused"
                  ? "Pausado"
                  : "Rascunho"}
            </span>
            {isAdmin && <button
              onClick={() =>
                setSelected({
                  ...agent,
                  knowledgeBaseIds: agent.knowledgeBases.map(
                    (base: any) => base.id
                  ),
                })
              }
            >
              Configurar
            </button>}
            {isAdmin && <button
              className="danger"
              onClick={() =>
                window.confirm("Excluir este agente?") &&
                remove.mutate({ id: agent.id })
              }
            >
              <Trash2 size={16} />
            </button>}
          </article>
        ))}
      </div>
      {!studio.data?.agents.length && (
        <div className="studio-empty">
          <WandSparkles size={38} />
          <strong>Crie seu primeiro agente de IA</strong>
          <p>
            O assistente poderá consultar o CRM, qualificar leads e encaminhar
            conversas.
          </p>
        </div>
      )}
    </div>
  );
}

function AgentWizard({
  initial,
  bases,
  onClose,
}: {
  initial: any;
  bases: any[];
  onClose: () => void;
}) {
  const [step, setStep] = useState(0),
    [agent, setAgent] = useState<any>(() => normalize(initial)),
    [testMessage, setTestMessage] = useState(""),
    [testResult, setTestResult] = useState("");
  const save = trpc.ai.saveStudioAgent.useMutation({ onSuccess: onClose });
  const preview = trpc.ai.previewAgent.useMutation({
    onSuccess: r => setTestResult(r.reply),
    onError: e => setTestResult(e.message),
  });
  const field = (key: string, value: any) =>
    setAgent({ ...agent, [key]: value });
  const saveAgent = (status: "draft" | "published", enabled: boolean) => {
    const temperature = Number(agent.temperature ?? 0.1);
    save.mutate({
      ...agent,
      temperature: Number.isFinite(temperature) ? temperature : 0.1,
      status,
      enabled,
    });
  };
  const publish = () => saveAgent("published", true);
  return (
    <div className="agent-wizard">
      <header>
        <button onClick={onClose}>
          <ChevronLeft size={18} />
          Agentes
        </button>
        <div>
          <h3>{agent.id ? agent.name || "Agente" : "Novo agente de IA"}</h3>
          <span>{agent.status === "published" ? "Publicado" : "Rascunho"}</span>
        </div>
      </header>
      <nav>
        {steps.map((label, index) => (
          <button
            key={label}
            className={`${step === index ? "active" : ""} ${step > index ? "done" : ""}`}
            onClick={() => setStep(index)}
          >
            <i>{step > index ? <Check size={15} /> : index + 1}</i>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <main>
        {step === 0 && <ProfileStep agent={agent} field={field} />}{" "}
        {step === 1 && <BehaviorStep agent={agent} field={field} />}{" "}
        {step === 2 && (
          <KnowledgeStep agent={agent} field={field} bases={bases} />
        )}{" "}
        {step === 3 && <SkillsStep agent={agent} field={field} />}{" "}
        {step === 4 && <FlowStep agent={agent} field={field} />}{" "}
        {step === 5 && (
          <TestStep
            agent={agent}
            field={field}
            message={testMessage}
            setMessage={setTestMessage}
            result={testResult}
            run={() => preview.mutate({
              agentType: agent.agentType,
              provider: agent.provider,
              model: agent.model,
              objective: agent.objective || "",
              instructions: agent.instructions || "",
              knowledgeContext: agent.knowledgeContext || "",
              temperature: Number(agent.temperature ?? 0.1),
              identity: agent.identity || {},
              behavior: agent.behavior || {},
              skills: Array.isArray(agent.skills) ? agent.skills : [],
              conversationFlow: Array.isArray(agent.conversationFlow) ? agent.conversationFlow : [],
              knowledgeBaseIds: Array.isArray(agent.knowledgeBaseIds) ? agent.knowledgeBaseIds : [],
              message: testMessage.trim(),
            })}
            pending={preview.isPending}
          />
        )}
      </main>
      <footer>
        <button
          className="service-secondary"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
        >
          Voltar
        </button>
        {save.error && (
          <p className="agent-wizard-error" role="alert">
            Não foi possível salvar o agente: {save.error.message}
          </p>
        )}
        <div>
          <button
            className="service-secondary"
            disabled={save.isPending || agent.name.trim().length < 2}
            onClick={() => saveAgent("draft", agent.enabled !== false)}
          >
            {save.isPending ? "Salvando..." : "Salvar rascunho"}
          </button>
          {step < 5 ? (
            <button
              className="service-primary"
              onClick={() => setStep(step + 1)}
            >
              Avançar
              <ChevronRight size={17} />
            </button>
          ) : (
            <button
              className="service-primary"
              disabled={save.isPending || agent.name.trim().length < 2}
              onClick={publish}
            >
              <Play size={17} />
              {save.isPending ? "Publicando..." : "Publicar agente"}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

function ProfileStep({
  agent,
  field,
}: {
  agent: any;
  field: (k: string, v: any) => void;
}) {
  return (
    <Step
      title="Perfil do agente"
      text="Defina quem é o agente e qual papel ele exerce no atendimento."
    >
      <div className="studio-form-grid">
        <Field label="Nome do agente">
          <input
            value={agent.name}
            onChange={e => field("name", e.target.value)}
            maxLength={120}
            placeholder="Ex.: Assistente Comercial ABR"
          />
        </Field>
        <Field label="Função">
          <select
            value={agent.agentType}
            onChange={e => field("agentType", e.target.value)}
          >
            <option value="triage">Triagem e qualificação</option>
            <option value="specialist">Especialista e fechamento</option>
          </select>
        </Field>
        <Field label="Provedor">
          <select
            value={agent.provider}
            onChange={e => field("provider", e.target.value)}
          >
            <option>Groq</option>
            <option>DeepSeek</option>
            <option>OpenAI</option>
            <option>Anthropic</option>
            <option>Google</option>
          </select>
        </Field>
        <Field label="Modelo">
          <input
            value={agent.model}
            onChange={e => field("model", e.target.value)}
            maxLength={120}
          />
        </Field>
        <Field label="Objetivo">
          <textarea
            value={agent.objective}
            onChange={e => field("objective", e.target.value)}
            placeholder="O que este agente deve alcançar?"
          />
        </Field>
        <Field label="Descrição">
          <textarea
            value={agent.description}
            onChange={e => field("description", e.target.value)}
            placeholder="Descrição para a equipe"
          />
        </Field>
        <Field label="Nome da empresa">
          <input
            value={agent.identity.company || ""}
            onChange={e =>
              field("identity", { ...agent.identity, company: e.target.value })
            }
          />
        </Field>
        <Field label="Idioma">
          <select
            value={agent.identity.language || "pt-BR"}
            onChange={e =>
              field("identity", { ...agent.identity, language: e.target.value })
            }
          >
            <option value="pt-BR">Português do Brasil</option>
            <option value="en">Inglês</option>
            <option value="es">Espanhol</option>
          </select>
        </Field>
      </div>
    </Step>
  );
}
function BehaviorStep({
  agent,
  field,
}: {
  agent: any;
  field: (k: string, v: any) => void;
}) {
  const options = (key: string, items: Array<[string, string]>) => (
    <div className="choice-row">
      {items.map(([value, label]) => (
        <button
          className={agent.behavior[key] === value ? "active" : ""}
          onClick={() => field("behavior", { ...agent.behavior, [key]: value })}
          key={value}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <Step
      title="Comportamento"
      text="Controle como o agente se apresenta e conduz a conversa."
    >
      <h4>Como deve se identificar?</h4>
      {options("persona", [
        ["human", "Atendente humano"],
        ["assistant", "Assistente de IA"],
      ])}
      <h4>Ritmo da conversa</h4>
      {options("pace", [
        ["dynamic", "Dinâmico"],
        ["natural", "Natural"],
        ["balanced", "Equilibrado"],
        ["detailed", "Detalhado"],
        ["analytical", "Analítico"],
      ])}
      <h4>Tom de comunicação</h4>
      {options("tone", [
        ["formal", "Formal"],
        ["professional", "Profissional"],
        ["casual", "Casual"],
        ["relaxed", "Descontraído"],
      ])}
      <h4>Uso de emoji</h4>
      {options("emoji", [
        ["none", "Nenhum"],
        ["discreet", "Discreto"],
        ["natural", "Natural"],
        ["expressive", "Expressivo"],
      ])}
      <Field label="Instruções personalizadas">
        <textarea
          value={agent.instructions}
          onChange={e => field("instructions", e.target.value)}
          placeholder="Regras, limites e orientações de comportamento"
        />
      </Field>
    </Step>
  );
}
function KnowledgeStep({
  agent,
  field,
  bases,
}: {
  agent: any;
  field: (k: string, v: any) => void;
  bases: any[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Step
      title="Conhecimento"
      text="Selecione as bases que o agente deve consultar antes de responder."
    >
      <div className="knowledge-picker">
        {bases.map(base => (
          <label key={base.id}>
            <input
              type="checkbox"
              checked={agent.knowledgeBaseIds.includes(base.id)}
              onChange={e =>
                field(
                  "knowledgeBaseIds",
                  e.target.checked
                    ? [...agent.knowledgeBaseIds, base.id]
                    : agent.knowledgeBaseIds.filter(
                        (id: string) => id !== base.id
                      )
                )
              }
            />
            <BookOpen size={20} />
            <span>
              <strong>{base.name}</strong>
              <small>{base.sources.length} fontes</small>
            </span>
          </label>
        ))}
        {!bases.length && (
          <div className="studio-empty compact">
            <BookOpen size={30} />
            <strong>Nenhuma base criada</strong>
            <p>
              Crie uma base com websites, documentos ou perguntas frequentes.
            </p>
          </div>
        )}
      </div>
      <Field label="Contexto adicional">
        <textarea
          value={agent.knowledgeContext}
          onChange={e => field("knowledgeContext", e.target.value)}
          placeholder="Produtos, regras comerciais, regiões e políticas internas"
        />
      </Field>
      <button className="service-secondary" onClick={() => setOpen(true)}>
        <Plus size={16} />
        Gerenciar bases de conhecimento
      </button>
      {open && <KnowledgeDrawer bases={bases} onClose={() => setOpen(false)} />}
    </Step>
  );
}
function SkillsStep({
  agent,
  field,
}: {
  agent: any;
  field: (k: string, v: any) => void;
}) {
  const skills = [
    [
      "qualify_lead",
      "Qualificar lead",
      "Coleta nome, CNPJ, necessidade e produto",
    ],
    [
      "lookup_customer",
      "Consultar cliente",
      "Busca cadastro, pedidos e histórico no CRM",
    ],
    [
      "create_opportunity",
      "Criar oportunidade",
      "Abre ou atualiza card no funil comercial",
    ],
    ["suggest_quote", "Apoiar cotação", "Prepara contexto para o vendedor"],
    ["handoff_human", "Falar com humano", "Transfere quando necessário"],
    [
      "schedule_visit",
      "Agendar visita",
      "Cria compromisso para vendedor externo",
    ],
  ];
  return (
    <Step
      title="Habilidades e automações"
      text="Escolha as ações que o agente pode executar no CRM."
    >
      <div className="skill-list">
        {skills.map(([value, title, text]) => (
          <label key={value}>
            <input
              type="checkbox"
              checked={agent.skills.includes(value)}
              onChange={e =>
                field(
                  "skills",
                  e.target.checked
                    ? [...agent.skills, value]
                    : agent.skills.filter((item: string) => item !== value)
                )
              }
            />
            <span>
              <strong>{title}</strong>
              <small>{text}</small>
            </span>
          </label>
        ))}
      </div>
    </Step>
  );
}
function FlowStep({
  agent,
  field,
}: {
  agent: any;
  field: (k: string, v: any) => void;
}) {
  const [name, setName] = useState(""),
    [objective, setObjective] = useState("");
  const add = () => {
    if (!name.trim()) return;
    field("conversationFlow", [
      ...agent.conversationFlow,
      {
        id: crypto.randomUUID(),
        name: name.trim(),
        objective: objective.trim(),
        automation: false,
      },
    ]);
    setName("");
    setObjective("");
  };
  return (
    <Step
      title="Etapas da conversa"
      text="Monte o roteiro que o agente seguirá durante o atendimento."
    >
      <div className="flow-stage-list">
        {agent.conversationFlow.map((item: any, index: number) => (
          <article key={item.id}>
            <i>{index + 1}</i>
            <div>
              <strong>{item.name}</strong>
              <p>{item.objective || "Sem objetivo informado"}</p>
            </div>
            <button
              onClick={() =>
                field(
                  "conversationFlow",
                  agent.conversationFlow.filter((x: any) => x.id !== item.id)
                )
              }
            >
              <Trash2 size={16} />
            </button>
          </article>
        ))}
      </div>
      <div className="flow-stage-form">
        <Field label="Nome da etapa">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Ex.: Saudação"
          />
        </Field>
        <Field label="Objetivo">
          <textarea
            value={objective}
            onChange={e => setObjective(e.target.value)}
            placeholder="O que o agente deve fazer nesta etapa"
          />
        </Field>
        <button className="service-secondary" onClick={add}>
          <Plus size={16} />
          Nova etapa
        </button>
      </div>
    </Step>
  );
}
function TestStep({
  agent,
  field,
  message,
  setMessage,
  result,
  run,
  pending,
}: {
  agent: any;
  field: (k: string, v: any) => void;
  message: string;
  setMessage: (v: string) => void;
  result: string;
  run: () => void;
  pending: boolean;
}) {
  return (
    <Step
      title="Teste e ativação"
      text="Converse com o agente antes de publicá-lo e defina quando ele entra em ação."
    >
      <div className="agent-test-layout">
        <div>
          <label className="activation-option">
            <input
              type="checkbox"
              checked={agent.activation.newMessage !== false}
              onChange={e =>
                field("activation", {
                  ...agent.activation,
                  newMessage: e.target.checked,
                })
              }
            />
            <MessageCircle size={20} />
            <span>
              <strong>Receber uma nova mensagem</strong>
              <small>O agente analisa automaticamente novas mensagens.</small>
            </span>
          </label>
          <Field label="Máximo de respostas automáticas em 24 horas">
            <input
              type="number"
              min="1"
              max="50"
              value={agent.activation.maxReplies || 12}
              onChange={e =>
                field("activation", {
                  ...agent.activation,
                  maxReplies: Number(e.target.value),
                })
              }
            />
            <small>Ao atingir o limite, o atendimento passa para modo manual.</small>
          </Field>
        </div>
        <div className="agent-test-chat">
          <header>
            <Bot size={19} />
            <strong>{agent.name || "Seu agente"}</strong>
          </header>
          <div>
            {result ? (
              <p>{result}</p>
            ) : (
              <span>Envie uma mensagem para testar o comportamento.</span>
            )}
          </div>
          <footer>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder="Digite uma mensagem de teste"
            />
            <button disabled={!message.trim() || pending} onClick={run}>
              {pending ? "…" : <Play size={18} />}
            </button>
          </footer>
        </div>
      </div>
    </Step>
  );
}

function KnowledgeDrawer({
  bases,
  onClose,
}: {
  bases: any[];
  onClose: () => void;
}) {
  const studio = trpc.ai.studio.useQuery();
  const [name, setName] = useState(""),
    [selected, setSelected] = useState<any>(bases[0] || null),
    [source, setSource] = useState({
      sourceType: "website",
      title: "",
      sourceUrl: "",
      content: "",
    });
  const saveBase = trpc.ai.saveKnowledgeBase.useMutation({
    onSuccess: r => {
      setSelected({ ...r, sources: [] });
      setName("");
      void studio.refetch();
    },
  });
  const add = trpc.ai.addKnowledgeSource.useMutation({
    onSuccess: () => {
      setSource({
        sourceType: "website",
        title: "",
        sourceUrl: "",
        content: "",
      });
      void studio.refetch();
    },
  });
  const current =
    studio.data?.knowledgeBases.find((base: any) => base.id === selected?.id) ||
    selected;
  return (
    <div className="knowledge-drawer-backdrop">
      <aside className="knowledge-drawer">
        <header>
          <div>
            <BookOpen size={22} />
            <strong>Base de conhecimento</strong>
          </div>
          <button onClick={onClose}>×</button>
        </header>
        <div className="knowledge-tabs">
          <button className="active">Criar e editar</button>
        </div>
        <section>
          <div className="knowledge-base-create">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Nome da nova base"
            />
            <button
              disabled={!name.trim()}
              onClick={() =>
                saveBase.mutate({ name, description: "", active: true })
              }
            >
              Criar
            </button>
          </div>
          <select
            value={current?.id || ""}
            onChange={e =>
              setSelected(
                studio.data?.knowledgeBases.find(
                  (base: any) => base.id === e.target.value
                )
              )
            }
          >
            <option value="">Selecione uma base</option>
            {studio.data?.knowledgeBases.map((base: any) => (
              <option value={base.id} key={base.id}>
                {base.name}
              </option>
            ))}
          </select>
          {current && (
            <>
              <div className="source-type-tabs">
                {[
                  ["website", Globe2, "Website"],
                  ["document", Upload, "Documento"],
                  ["faq", MessageCircle, "Perguntas e respostas"],
                  ["text", FileText, "Texto"],
                ].map(([value, Icon, label]: any) => (
                  <button
                    className={source.sourceType === value ? "active" : ""}
                    onClick={() => setSource({ ...source, sourceType: value })}
                    key={value}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
              <Field label="Título">
                <input
                  value={source.title}
                  onChange={e =>
                    setSource({ ...source, title: e.target.value })
                  }
                />
              </Field>
              {source.sourceType === "website" ? (
                <Field label="Endereço do website">
                  <input
                    value={source.sourceUrl}
                    onChange={e =>
                      setSource({ ...source, sourceUrl: e.target.value })
                    }
                    placeholder="https://"
                  />
                </Field>
              ) : (
                <Field label="Conteúdo">
                  <textarea
                    value={source.content}
                    onChange={e =>
                      setSource({ ...source, content: e.target.value })
                    }
                    placeholder="Cole ou descreva o conteúdo da fonte"
                  />
                </Field>
              )}
              <button
                className="service-primary"
                disabled={!source.title.trim() || add.isPending}
                onClick={() =>
                  add.mutate({
                    knowledgeBaseId: current.id,
                    ...source,
                    sourceType: source.sourceType as any,
                  })
                }
              >
                <Plus size={16} />
                Adicionar fonte
              </button>
              <div className="knowledge-source-list">
                {current.sources?.map((item: any) => (
                  <article key={item.id}>
                    <BookOpen size={16} />
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.sourceType}</small>
                    </span>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </aside>
    </div>
  );
}
function Step({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <section className="wizard-step">
      <h3>{title}</h3>
      <p className="wizard-description">{text}</p>
      {children}
    </section>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="studio-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function normalize(agent: any) {
  return {
    ...emptyAgent,
    ...agent,
    description: typeof agent.description === "string" ? agent.description : "",
    temperature: Number.isFinite(Number(agent.temperature))
      ? Number(agent.temperature)
      : 0.1,
    identity: { ...emptyAgent.identity, ...(agent.identity || {}) },
    behavior: { ...emptyAgent.behavior, ...(agent.behavior || {}) },
    activation: { ...emptyAgent.activation, ...(agent.activation || {}) },
    skills: agent.skills || [],
    conversationFlow: agent.conversationFlow || [],
    knowledgeBaseIds: agent.knowledgeBaseIds || [],
  };
}
