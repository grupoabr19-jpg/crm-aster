import { trpc } from "@/lib/trpc";
import { Background, Controls, Handle, MiniMap, Position, ReactFlow, addEdge, useEdgesState, useNodesState, type Connection } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Bot, CheckCircle2, GitBranch, MessageCircle, Play, Plus, Send, Trash2, UserRoundCheck, Workflow } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import "../ai-studio.css";

type NodeKind = "start" | "message" | "question" | "condition" | "transfer";
type BotNodeData = { [key: string]: unknown; title: string; content?: string; variable?: string; condition?: { fact: string; operator: string; value: string } };
const labels: Record<NodeKind, string> = { start: "Início", message: "Enviar mensagem", question: "Fazer pergunta", condition: "Condição", transfer: "Falar com humano" };
const icons = { start: Play, message: Send, question: MessageCircle, condition: GitBranch, transfer: UserRoundCheck };

function FlowCard({ id, type, data, selected }: any) {
  const kind = type as NodeKind;
  const Icon = icons[kind] || Workflow;
  const summary = kind === "condition" ? `${data.condition?.fact || "mensagem"} ${data.condition?.operator || "contém"} ${data.condition?.value || "..."}` : data.content || (kind === "start" ? "Gatilho recebido" : "Configure este bloco");
  return <article className={`bot-graph-node ${selected ? "selected" : ""}`}>
    {kind !== "start" && <Handle type="target" position={Position.Top} />}
    <header><Icon size={17} /><strong>{data.title || labels[kind]}</strong></header><p>{String(summary).slice(0, 110)}</p>
    {kind === "condition" ? <><span className="branch-label false">Não</span><Handle id="false" type="source" position={Position.Bottom} style={{ left: "28%" }} /><span className="branch-label true">Sim</span><Handle id="true" type="source" position={Position.Bottom} style={{ left: "72%" }} /></> : kind !== "transfer" ? <Handle id="default" type="source" position={Position.Bottom} /> : null}
    <span className="node-id">{id.slice(0, 6)}</span>
  </article>;
}
const nodeTypes = { start: FlowCard, message: FlowCard, question: FlowCard, condition: FlowCard, transfer: FlowCard };

export default function BotsStudio() {
  const studio = trpc.ai.studio.useQuery();
  const [editing, setEditing] = useState<any | null>(null);
  const remove = trpc.ai.deleteBotFlow.useMutation({ onSuccess: () => void studio.refetch() });
  if (editing) return <BotBuilder initial={editing} channels={studio.data?.channels ?? []} onClose={() => { setEditing(null); void studio.refetch(); }} />;
  return <section className="service-content bot-studio">
    <div className="ai-studio-heading"><div><span className="service-kicker">AUTOMAÇÃO DE ATENDIMENTO</span><h3>Bots</h3><p>Desenhe gatilhos, decisões, coleta de dados e transferência. O fluxo publicado é executado nas conversas reais.</p></div><button className="service-primary" onClick={() => setEditing(emptyFlow())}><Plus size={17} />Novo bot</button></div>
    <div className="bot-flow-list">{studio.data?.bots.map((flow: any) => <article key={flow.id}><span className="bot-flow-icon"><Bot size={22} /></span><div><strong>{flow.name}</strong><p>{flow.description || "Fluxo de atendimento"}</p><small>{flow.channelName || "Todos os canais"} · versão {flow.version}</small></div><span className={`studio-status ${flow.status}`}>{flow.status === "published" ? "Publicado" : flow.status === "paused" ? "Pausado" : "Rascunho"}</span><button className="entity-action" onClick={() => setEditing(normalizeFlow(flow))}>Editar fluxo</button><button className="entity-action danger" onClick={() => window.confirm("Excluir este fluxo?") && remove.mutate({ id: flow.id })}>Excluir</button></article>)}</div>
    {!studio.data?.bots.length && <div className="studio-empty"><Workflow size={40} /><strong>Crie seu primeiro bot</strong><p>Conecte os blocos e publique para automatizar o atendimento.</p></div>}
  </section>;
}

function BotBuilder({ initial, channels, onClose }: { initial: any; channels: any[]; onClose: () => void }) {
  const normalized = useMemo(() => normalizeFlow(initial), [initial]);
  const [meta, setMeta] = useState(() => ({ ...normalized, nodes: undefined, edges: undefined }));
  const [nodes, setNodes, onNodesChange] = useNodesState(normalized.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(normalized.edges);
  const [selectedId, setSelectedId] = useState<string | null>(nodes[0]?.id || null);
  const selected = nodes.find(node => node.id === selectedId);
  const save = trpc.ai.saveBotFlow.useMutation({ onSuccess: onClose });
  const onConnect = useCallback((connection: Connection) => setEdges(items => addEdge({ ...connection, animated: true }, items)), [setEdges]);
  const add = (type: NodeKind) => {
    const id = crypto.randomUUID(), node = makeNode(id, type, nodes.length);
    setNodes(items => [...items, node]);
    const source = selectedId || nodes[nodes.length - 1]?.id, sourceNode = nodes.find(item => item.id === source);
    if (source && sourceNode?.type !== "condition" && sourceNode?.type !== "transfer") setEdges(items => addEdge({ id: `${source}-${id}`, source, target: id, sourceHandle: "default", animated: true }, items));
    setSelectedId(id);
  };
  const updateSelected = (patch: Partial<BotNodeData>) => selectedId && setNodes(items => items.map(node => node.id === selectedId ? { ...node, data: { ...node.data, ...patch } } : node));
  const deleteSelected = () => { if (!selectedId || selected?.type === "start") return; setNodes(items => items.filter(node => node.id !== selectedId)); setEdges(items => items.filter(edge => edge.source !== selectedId && edge.target !== selectedId)); setSelectedId(nodes.find(node => node.type === "start")?.id || null); };
  const submit = (status: "draft" | "published") => save.mutate({ ...meta, status, nodes: nodes.map(node => ({ id: node.id, type: node.type, position: node.position, title: node.data.title, content: node.data.content || "", variable: node.data.variable || "", condition: node.data.condition || null, data: node.data })), edges: edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({ id, source, target, sourceHandle, targetHandle })) });
  return <section className="service-content bot-automation-builder"><div className="bot-builder">
    <aside className="bot-palette"><h3>Blocos do fluxo</h3><p>Adicione e conecte as saídas no quadro.</p>{(["message", "question", "condition", "transfer"] as NodeKind[]).map(type => { const Icon = icons[type]; return <button key={type} onClick={() => add(type)}><Icon size={17} />{labels[type]}</button>; })}<NodeEditor node={selected} update={updateSelected} remove={deleteSelected} /></aside>
    <div className="bot-builder-main"><div className="bot-builder-head"><input value={meta.name} onChange={event => setMeta({ ...meta, name: event.target.value })} placeholder="Nome do fluxo" /><select value={meta.channelId || ""} onChange={event => setMeta({ ...meta, channelId: event.target.value })}><option value="">Todos os canais</option>{channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}</select><select value={meta.triggerType} onChange={event => { const triggerType = event.target.value; setMeta({ ...meta, triggerType, triggerConfig: triggerType === "outside_hours" ? { start: meta.triggerConfig?.start || "07:24", end: meta.triggerConfig?.end || "17:00", timezone: meta.triggerConfig?.timezone || "America/Sao_Paulo" } : meta.triggerConfig }); }}><option value="new_conversation">Nova conversa</option><option value="message_received">Toda mensagem recebida</option><option value="outside_hours">Fora do horário</option><option value="keyword">Palavra-chave</option></select>{meta.triggerType === "keyword" && <input value={meta.triggerConfig?.keyword || ""} onChange={event => setMeta({ ...meta, triggerConfig: { ...meta.triggerConfig, keyword: event.target.value } })} placeholder="Palavra-chave do gatilho" />}{meta.triggerType === "outside_hours" && <><label className="bot-hours-field">Início do expediente<input type="time" value={meta.triggerConfig?.start || "07:24"} onChange={event => setMeta({ ...meta, triggerConfig: { ...meta.triggerConfig, start: event.target.value, timezone: meta.triggerConfig?.timezone || "America/Sao_Paulo" } })} /></label><label className="bot-hours-field">Fim do expediente<input type="time" value={meta.triggerConfig?.end || "17:00"} onChange={event => setMeta({ ...meta, triggerConfig: { ...meta.triggerConfig, end: event.target.value, timezone: meta.triggerConfig?.timezone || "America/Sao_Paulo" } })} /></label><span className="bot-hours-timezone">Fuso: {meta.triggerConfig?.timezone || "America/Sao_Paulo"} · todos os dias</span></>}</div>
      <div className="bot-canvas"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => setSelectedId(node.id)} fitView deleteKeyCode={["Backspace", "Delete"]}><Background gap={18} size={1} /><Controls /><MiniMap pannable zoomable /></ReactFlow></div>
      <footer className="bot-builder-footer"><span className="bot-runtime-note">Execução com retomada de perguntas, condições Sim/Não e histórico de eventos.</span><button className="service-secondary" onClick={onClose}>Cancelar</button><button className="service-secondary" disabled={!meta.name.trim() || save.isPending} onClick={() => submit("draft")}>Salvar rascunho</button><button className="service-primary" disabled={!meta.name.trim() || nodes.length < 2 || edges.length < 1 || save.isPending} onClick={() => submit("published")}><CheckCircle2 size={17} />Publicar fluxo</button></footer>
    </div>
  </div></section>;
}

function NodeEditor({ node, update, remove }: { node: any; update: (patch: Partial<BotNodeData>) => void; remove: () => void }) {
  if (!node) return <div className="bot-node-editor"><small>Selecione um bloco para configurar.</small></div>;
  const kind = node.type as NodeKind, data = node.data as BotNodeData;
  return <div className="bot-node-editor"><div className="node-editor-head"><strong>{labels[kind]}</strong>{kind !== "start" && <button onClick={remove} aria-label="Remover bloco"><Trash2 size={15} /></button>}</div>
    {kind === "start" && <small>O fluxo começa aqui quando o gatilho é atendido.</small>}
    {(["message", "question"] as string[]).includes(kind) && <><label>Texto<textarea value={data.content || ""} onChange={event => update({ content: event.target.value })} placeholder={kind === "question" ? "Pergunta enviada ao cliente" : "Mensagem enviada"} /></label>{kind === "question" && <label>Salvar resposta como<input value={data.variable || ""} onChange={event => update({ variable: event.target.value.replace(/\s+/g, "_") })} placeholder="ex.: cnpj" /></label>}</>}
    {kind === "condition" && <><label>Dado<select value={data.condition?.fact || "lastMessage"} onChange={event => update({ condition: { ...(data.condition || { operator: "includesText", value: "" }), fact: event.target.value } })}><option value="lastMessage">Última mensagem</option><option value="cnpj">Resposta: cnpj</option><option value="interesse">Resposta: interesse</option></select></label><label>Operador<select value={data.condition?.operator || "includesText"} onChange={event => update({ condition: { ...(data.condition || { fact: "lastMessage", value: "" }), operator: event.target.value } })}><option value="includesText">contém</option><option value="equal">é igual</option><option value="notEqual">é diferente</option></select></label><label>Valor<input value={data.condition?.value || ""} onChange={event => update({ condition: { ...(data.condition || { fact: "lastMessage", operator: "includesText" }), value: event.target.value } })} /></label><small>Conecte as saídas “Sim” e “Não” aos próximos blocos.</small></>}
    {kind === "transfer" && <label>Destino<select value={data.content || "human"} onChange={event => update({ content: event.target.value })}><option value="human">Qualquer atendente</option><option value="commercial">Comercial</option><option value="support">Atendimento</option></select></label>}
  </div>;
}

function makeNode(id: string, type: NodeKind, index: number) { return { id, type, position: { x: 80 + (index % 3) * 330, y: 60 + Math.floor(index / 3) * 210 }, data: { title: labels[type], content: type === "transfer" ? "human" : "", variable: type === "question" ? `resposta_${index}` : "", condition: type === "condition" ? { fact: "lastMessage", operator: "includesText", value: "" } : undefined } }; }
function emptyFlow() { const start = makeNode(crypto.randomUUID(), "start", 0); return { name: "", description: "", triggerType: "new_conversation", triggerConfig: {}, channelId: "", nodes: [start], edges: [], status: "draft" }; }
function normalizeFlow(flow: any) {
  const base = emptyFlow(), rawNodes = Array.isArray(flow?.nodes) && flow.nodes.length ? flow.nodes : base.nodes;
  const nodes = rawNodes.map((node: any, index: number) => ({ id: node.id || crypto.randomUUID(), type: node.type || "message", position: node.position || { x: 90 + (index % 3) * 330, y: 60 + Math.floor(index / 3) * 210 }, data: { title: node.title || node.data?.title || labels[node.type as NodeKind] || "Bloco", content: node.content ?? node.data?.content ?? "", variable: node.variable ?? node.data?.variable ?? "", condition: node.condition ?? node.data?.condition } }));
  const triggerConfig = flow?.triggerConfig || {};
  return { ...base, ...flow, triggerConfig: flow?.triggerType === "outside_hours" ? { start: "07:24", end: "17:00", timezone: "America/Sao_Paulo", ...triggerConfig } : triggerConfig, channelId: flow?.channelId || "", nodes, edges: Array.isArray(flow?.edges) ? flow.edges.map((edge: any) => ({ ...edge, animated: true })) : [] };
}
