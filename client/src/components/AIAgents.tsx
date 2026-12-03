import { trpc } from "@/lib/trpc";
import { useState } from "react";
import AIStudio from "./AIStudio";
import "../ai-agents.css";
import "../ai-provider-status.css";

type Section = "operation" | "configuration" | "audit";

export default function AIAgents() {
  const [section, setSection] = useState<Section>("operation");
  return (
    <section className="service-content ai-agents-page">
      <div className="service-hero">
        <div>
          <span className="service-kicker">AUTOMAÇÃO E IA</span>
          <h2>Agentes de IA</h2>
          <p>
            Triagem contextual com a base única do CRM, especialista e decisões
            auditáveis.
          </p>
        </div>
      </div>
      <div className="service-tabs">
        {(
          [
            ["operation", "Operação assistida"],
            ["configuration", "Configuração"],
            ["audit", "Auditoria"],
          ] as const
        ).map(([value, label]) => (
          <button
            className={section === value ? "active" : ""}
            key={value}
            onClick={() => setSection(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {section === "operation" && <AssistantOperation />}
      {section === "configuration" && <AIStudio />}
      {section === "audit" && <DecisionAudit />}
    </section>
  );
}

function AssistantOperation() {
  const conversations = trpc.conversations.list.useQuery(
    { status: "open" },
    { refetchInterval: 10_000 }
  );
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<any>(null);
  const process = trpc.ai.processConversation.useMutation({
    onSuccess: setResult,
    onError: error => window.alert(error.message),
  });
  const mode = trpc.ai.setConversationMode.useMutation({
    onSuccess: () => void conversations.refetch(),
    onError: error => window.alert(error.message),
  });
  const active = conversations.data?.find((item: any) => item.id === selected);
  return (
    <div className="ai-operation">
      <aside className="ai-conversation-list">
        <h3>Conversas abertas</h3>
        {conversations.data
          ?.filter((item: any) => item.conversationType !== "group")
          .map((item: any) => (
            <button
              className={selected === item.id ? "selected" : ""}
              key={item.id}
              onClick={() => {
                setSelected(item.id);
                setResult(null);
              }}
            >
              <strong>{item.displayName || item.phone}</strong>
              <span>{item.lastMessageText || "Sem texto"}</span>
              <small>
                {item.aiMode === "manual"
                  ? "Atendimento manual"
                  : "Assistente disponível"}
              </small>
            </button>
          ))}
      </aside>
      <div className="ai-assistant-workspace">
        {active ? (
          <>
            <div className="ai-editor-head">
              <div>
                <span className="service-kicker">CONVERSA SELECIONADA</span>
                <h3>{active.displayName || active.phone}</h3>
                <small>{active.phone}</small>
              </div>
              <span
                className={
                  active.aiMode === "manual" ? "ai-manual" : "ai-active"
                }
              >
                {active.aiMode === "manual" ? "Manual" : "Assistida"}
              </span>
            </div>
            <p className="ai-message-preview">{active.lastMessageText}</p>
            <div className="operations-actions">
              <button
                className="service-primary"
                disabled={process.isPending || active.aiMode === "manual"}
                onClick={() => process.mutate({ conversationId: active.id })}
              >
                {process.isPending
                  ? "Analisando histórico..."
                  : "Analisar e atualizar CRM"}
              </button>
              <button
                className="service-secondary"
                disabled={mode.isPending}
                onClick={() =>
                  mode.mutate({
                    conversationId: active.id,
                    mode: active.aiMode === "manual" ? "assist" : "manual",
                  })
                }
              >
                {active.aiMode === "manual"
                  ? "Reativar assistente"
                  : "Assumir manualmente"}
              </button>
            </div>
            {result && (
              <div className="ai-decision-result">
                <div className="ai-decision-metrics">
                  <span>
                    <small>Intenção</small>
                    <strong>{result.intent}</strong>
                  </span>
                  <span>
                    <small>Etapa</small>
                    <strong>{result.leadStage}</strong>
                  </span>
                  <span>
                    <small>Confiança</small>
                    <strong>
                      {Math.round(Number(result.confidence) * 100)}%
                    </strong>
                  </span>
                  <span>
                    <small>Fluxo</small>
                    <strong>
                      {result.escalated ? "Especialista" : "Triagem"}
                    </strong>
                  </span>
                </div>
                <h4>Resposta sugerida</h4>
                <p>{result.reply}</p>
                <button
                  className="service-secondary"
                  onClick={() => navigator.clipboard.writeText(result.reply)}
                >
                  Copiar resposta
                </button>
                <small>
                  Cadastro e card atualizados · decisão {result.decisionId}
                </small>
              </div>
            )}
          </>
        ) : (
          <div className="empty-service">
            <h2>Selecione uma conversa</h2>
            <p>
              A IA consulta cadastro, histórico, produtos consumidos e pedidos
              antes de sugerir a resposta.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function AgentConfiguration() {
  const isAdmin = trpc.auth.me.useQuery().data?.role === "admin";
  const query = trpc.ai.agents.useQuery();
  const providers = trpc.ai.providerStatus.useQuery();
  const [selected, setSelected] = useState<any>(null);
  const [test, setTest] = useState("");
  const [result, setResult] = useState<any>(null);
  const triage = trpc.ai.triage.useMutation({
    onSuccess: setResult,
    onError: error => window.alert(error.message),
  });
  const specialist = trpc.ai.specialist.useMutation({
    onSuccess: setResult,
    onError: error => window.alert(error.message),
  });
  return (
    <>
      <div className="ai-provider-status">
        <span>
          Triagem:{" "}
          <strong>
            {providers.data?.triage.provider} · {providers.data?.triage.model}
          </strong>
        </span>
        <span>
          Especialista:{" "}
          <strong>
            {providers.data?.specialist.provider} ·{" "}
            {providers.data?.specialist.model}
          </strong>
          {providers.data?.specialist.fallback ? " (fallback automático)" : ""}
        </span>
      </div>
      <div className="ai-agent-grid">
        {query.data?.map((agent: any) => (
          <article
            className={`ai-agent-card ${selected?.id === agent.id ? "selected" : ""}`}
            key={agent.id}
            onClick={() => setSelected({ ...agent })}
          >
            <strong>{agent.name}</strong>
            <span>
              {agent.provider} · {agent.model}
            </span>
            <small>{agent.objective}</small>
            <em>{agent.enabled ? "Ativo" : "Desativado"}</em>
          </article>
        ))}
      </div>
      {isAdmin && selected && (
        <AgentEditor
          agent={selected}
          onClose={() => {
            setSelected(null);
            void query.refetch();
          }}
        />
      )}
      <div className="ai-test-panel">
        <h3>Teste isolado</h3>
        <textarea
          value={test}
          onChange={event => setTest(event.target.value)}
          placeholder="Mensagem de um cliente para simulação"
        />
        <div>
          <button
            className="service-primary"
            disabled={!test.trim() || triage.isPending}
            onClick={() => triage.mutate({ message: test.trim() })}
          >
            Testar triagem
          </button>
          <button
            className="service-secondary"
            disabled={!test.trim() || specialist.isPending}
            onClick={() => specialist.mutate({ message: test.trim() })}
          >
            Testar especialista
          </button>
        </div>
        {result && (
          <pre className="ai-result">{JSON.stringify(result, null, 2)}</pre>
        )}
      </div>
    </>
  );
}

function DecisionAudit() {
  const query = trpc.ai.decisions.useQuery(undefined, {
    refetchInterval: 15_000,
  });
  return (
    <div className="contact-grid">
      {query.data?.map((item: any) => (
        <article className="contact-card" key={item.id}>
          <strong>
            {item.conversationName || "Conversa"} · {item.intent}
          </strong>
          <span>{item.responseText}</span>
          <small>
            {item.agentType} · {item.leadStage} ·{" "}
            {Math.round(Number(item.confidence) * 100)}%{" "}
            {item.escalated ? "· escalado" : ""}
          </small>
          <small>
            {new Date(item.createdAt).toLocaleString("pt-BR")} ·{" "}
            {item.actor || "sistema"}
          </small>
        </article>
      ))}
      {!query.data?.length && (
        <p className="service-muted">Nenhuma decisão registrada.</p>
      )}
    </div>
  );
}

function AgentEditor({ agent, onClose }: { agent: any; onClose: () => void }) {
  const [objective, setObjective] = useState(agent.objective || "");
  const [instructions, setInstructions] = useState(agent.instructions || "");
  const [knowledgeContext, setKnowledgeContext] = useState(
    agent.knowledgeContext || ""
  );
  const [temperature, setTemperature] = useState(
    Number(agent.temperature || 0.1)
  );
  const [enabled, setEnabled] = useState(Boolean(agent.enabled));
  const save = trpc.ai.updateAgent.useMutation({
    onSuccess: onClose,
    onError: error => window.alert(error.message),
  });
  return (
    <div className="ai-editor">
      <div className="ai-editor-head">
        <div>
          <span className="service-kicker">CONFIGURAR AGENTE</span>
          <h3>{agent.name}</h3>
          <small>
            {agent.provider} · {agent.model}
          </small>
        </div>
        <button className="service-secondary" onClick={onClose}>
          Fechar
        </button>
      </div>
      <label>
        Objetivo
        <input
          value={objective}
          onChange={event => setObjective(event.target.value)}
        />
      </label>
      <label>
        Instruções de comportamento
        <textarea
          value={instructions}
          onChange={event => setInstructions(event.target.value)}
        />
      </label>
      <label>
        Contexto/base de conhecimento
        <textarea
          value={knowledgeContext}
          onChange={event => setKnowledgeContext(event.target.value)}
          placeholder="Produtos, regras comerciais, regiões e políticas"
        />
      </label>
      <label>
        Temperatura ({temperature})
        <input
          type="range"
          min="0"
          max="2"
          step="0.1"
          value={temperature}
          onChange={event => setTemperature(Number(event.target.value))}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={event => setEnabled(event.target.checked)}
        />{" "}
        Agente ativo
      </label>
      <button
        className="service-primary"
        disabled={save.isPending}
        onClick={() =>
          save.mutate({
            id: agent.id,
            objective,
            instructions,
            knowledgeContext,
            temperature,
            enabled,
          })
        }
      >
        Salvar configuração
      </button>
    </div>
  );
}
