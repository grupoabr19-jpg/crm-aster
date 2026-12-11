import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Check, Pencil, RefreshCw, ShieldAlert } from "lucide-react";
import "./lifecycle-automations.css";

type AutomationKind = "nps" | "delivery_confirmation";
type TemplateDraft = { kind: AutomationKind; name: string; purpose: string; message: string; active: boolean };
type AutomationTemplate = {
  kind: AutomationKind;
  name: string;
  purpose: string;
  message: string;
  active: boolean;
  triggerType: string;
};

const kindLabels: Record<AutomationKind, string> = {
  nps: "Pesquisa NPS",
  delivery_confirmation: "Confirmação de entrega",
};

function dateTime(value: string | Date | null | undefined) {
  return value ? new Date(value).toLocaleString("pt-BR") : "—";
}

export default function LifecycleAutomations() {
  const me = trpc.auth.me.useQuery().data;
  const canManage = me?.role === "admin" || me?.role === "supervisor";
  const utils = trpc.useUtils();
  const query = trpc.management.automations.useQuery(undefined, { refetchInterval: 30_000 });
  const save = trpc.management.saveAutomationTemplate.useMutation({
    onSuccess: async () => {
      setDraft(null);
      setError(null);
      await utils.management.automations.invalidate();
    },
    onError: mutationError => setError(mutationError.message),
  });
  const resolve = trpc.management.resolveDeliveryOccurrence.useMutation({
    onSuccess: () => void utils.management.automations.invalidate(),
    onError: mutationError => setError(mutationError.message),
  });
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const data = query.data;
  const summary = data?.summary;

  const edit = (template: AutomationTemplate) => {
    setError(null);
    setDraft({ kind: template.kind, name: template.name, purpose: template.purpose, message: template.message, active: template.active });
  };
  const submit = () => draft && save.mutate(draft);

  return <section className="lifecycle-automations">
    <header className="lifecycle-header">
      <div><span className="lifecycle-kicker">AUTOMAÇÕES PÓS-VENDA</span><h2>Pesquisas e confirmação de entrega</h2><p>Templates, disparos, respostas e ocorrências vinculados aos atendimentos e pedidos.</p></div>
      <button className="lifecycle-refresh" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw size={15}/>Atualizar</button>
    </header>
    {query.isLoading ? <div className="lifecycle-empty">Carregando automações…</div>
      : query.error ? <div className="lifecycle-error" role="alert">{query.error.message}</div>
      : <>
        <div className="lifecycle-kpis">
          <Kpi label="Pesquisas disparadas" value={summary?.npsSent ?? 0}/>
          <Kpi label="Pesquisas respondidas" value={summary?.npsAnswered ?? 0}/>
          <Kpi label="Taxa de resposta" value={`${Number(summary?.npsResponseRate ?? 0).toFixed(1)}%`}/>
          <Kpi label="Nota média" value={summary?.averageScore == null ? "—" : `${Number(summary.averageScore).toFixed(1)}/10`}/>
          <Kpi label="NPS geral" value={summary?.npsAnswered ? Number(summary.nps).toFixed(1) : "—"}/>
          <Kpi label="Confirmações disparadas" value={summary?.deliverySent ?? 0}/>
          <Kpi label="Entregas confirmadas" value={summary?.deliveryConfirmed ?? 0}/>
          <Kpi label="Entregas com ocorrência" value={summary?.deliveryIssues ?? 0}/>
        </div>

        <div className="lifecycle-template-grid">
          {data?.templates.map(template => <article className="lifecycle-template" key={template.kind}>
            <div className="lifecycle-template-title"><div><span className={`lifecycle-status ${template.active ? "enabled" : "disabled"}`}>{template.active ? "Ativo" : "Inativo"}</span><h3>{template.name}</h3></div>{canManage && <button className="lifecycle-edit" onClick={() => edit(template)}><Pencil size={14}/>Editar</button>}</div>
            <p>{template.purpose}</p><small>Gatilho: {template.triggerType === "after_sales_closed" ? "Pós-venda → Encerrado" : "Pedido marcado como entregue"}</small>
            <pre>{template.message}</pre>
          </article>)}
        </div>
        {draft && <section className="lifecycle-editor">
          <div className="lifecycle-editor-heading"><div><span>EDITAR TEMPLATE</span><h3>{kindLabels[draft.kind]}</h3></div><label className="lifecycle-active"><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })}/> Ativo</label></div>
          <label>Nome<input value={draft.name} maxLength={160} onChange={event => setDraft({ ...draft, name: event.target.value })}/></label>
          <label>Finalidade<textarea value={draft.purpose} rows={2} maxLength={2000} onChange={event => setDraft({ ...draft, purpose: event.target.value })}/></label>
          <label>Mensagem<textarea value={draft.message} rows={5} maxLength={4000} onChange={event => setDraft({ ...draft, message: event.target.value })}/></label>
          <small>Variáveis aceitas: {"{nome}"}, {"{vendedor}"} e, na confirmação, {"{pedido}"}.</small>
          <div className="lifecycle-editor-actions"><button onClick={() => setDraft(null)} disabled={save.isPending}>Cancelar</button><button className="primary" onClick={submit} disabled={save.isPending || !draft.name.trim() || !draft.message.trim()}><Check size={15}/>{save.isPending ? "Salvando…" : "Salvar template"}</button></div>
        </section>}

        {error && <div className="lifecycle-error" role="alert">{error}</div>}
        {!canManage && <p className="lifecycle-permission"><ShieldAlert size={15}/>Somente Administradores e Supervisores podem editar templates e tratar ocorrências.</p>}

        <section className="lifecycle-panel">
          <h3>Histórico de disparos</h3>
          <div className="lifecycle-table-wrap"><table><thead><tr><th>Data</th><th>Fluxo</th><th>Contato</th><th>Destinatário</th><th>Departamento</th><th>Status</th><th>Entregue / visualizado</th><th>Resposta / erro</th></tr></thead><tbody>
            {data?.runs.map(run => <tr key={run.id}><td>{dateTime(run.createdAt)}</td><td>{kindLabels[run.kind as AutomationKind]}</td><td>{run.contactName}</td><td>{run.recipient || "—"}</td><td>{run.department}</td><td><Status value={run.status}/></td><td>{run.readAt ? `Visualizada ${dateTime(run.readAt)}` : run.deliveredAt ? `Entregue ${dateTime(run.deliveredAt)}` : "—"}</td><td>{run.responseText || run.errorMessage || "—"}</td></tr>)}
          </tbody></table>{!data?.runs.length && <div className="lifecycle-empty">Ainda não há disparos registrados.</div>}</div>
        </section>

        <div className="lifecycle-lower-grid">
          <section className="lifecycle-panel"><h3>Histórico de avaliações</h3><div className="lifecycle-table-wrap"><table><thead><tr><th>Data</th><th>Cliente</th><th>Nota</th><th>Departamento</th><th>Vendedor</th><th>Comentário</th></tr></thead><tbody>{data?.surveys.map(item=><tr key={item.id}><td>{dateTime(item.respondedAt)}</td><td>{item.contactName || "—"}</td><td>{item.score}/10</td><td>{item.department || "—"}</td><td>{item.sellerName || "—"}</td><td>{item.comment || "—"}</td></tr>)}</tbody></table>{!data?.surveys.length&&<div className="lifecycle-empty">Nenhuma pesquisa respondida.</div>}</div></section>
          <section className="lifecycle-panel"><h3>Ocorrências de entrega</h3><div className="lifecycle-table-wrap"><table><thead><tr><th>Data</th><th>Pedido</th><th>Cliente</th><th>Tipo</th><th>Relato</th><th>Situação</th>{canManage&&<th/>}</tr></thead><tbody>{data?.deliveries.filter(item=>item.responseType!=="pending").map(item=><tr key={item.id}><td>{dateTime(item.respondedAt)}</td><td>{item.orderNumber || item.orderId}</td><td>{item.contactName || "—"}</td><td>{item.responseType}</td><td>{item.details || "—"}</td><td><Status value={item.issueStatus}/></td>{canManage&&<td>{["open","awaiting_details"].includes(item.issueStatus)&&<button className="lifecycle-resolve" onClick={()=>resolve.mutate({id:item.id})} disabled={resolve.isPending}>Resolver</button>}</td>}</tr>)}</tbody></table>{!data?.deliveries.some(item=>item.responseType!=="pending")&&<div className="lifecycle-empty">Nenhuma ocorrência registrada.</div>}</div></section>
        </div>
      </>}
  </section>;
}

function Kpi({label,value}:{label:string;value:string|number}) {
  return <article className="lifecycle-kpi"><span>{label}</span><strong>{value}</strong></article>;
}

function Status({value}:{value:string}) {
  const labels:Record<string,string>={queued:"Na fila",sent:"Enviada",delivered:"Entregue",read:"Visualizada",responded:"Respondida",failed:"Falhou",pending:"Pendente",confirmed:"Confirmada",divergence:"Divergência",missing:"Faltou produto",delivery_problem:"Problema",open:"Em aberto",awaiting_details:"Aguardando relato",awaiting_customer:"Aguardando confirmação do cliente",resolved:"Resolvida",not_applicable:"—"};
  return <span className={`lifecycle-status ${value==="failed"||value==="open"||value==="awaiting_details"||value==="awaiting_customer"?"attention":value==="responded"||value==="confirmed"||value==="resolved"?"enabled":"disabled"}`}>{labels[value] || value}</span>;
}
