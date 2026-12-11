import { useState } from "react";
import { trpc } from "@/lib/trpc";
import OrderDraftEditor from "./OrderDraftEditor";

type Opportunity = { id: string; title: string };

function whatsappNumber(phone: string | null) {
  const value = phone?.trim() ?? "";
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  if (value.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
  if (/^[1-9]\d{9,10}$/.test(digits)) return `55${digits}`;
  return /^55[1-9]\d{9,10}$/.test(digits) ? digits : null;
}

export default function CustomerActions({ id, contact, phone, opportunities }: {
  id: string;
  contact: any;
  phone: string | null;
  opportunities: Opportunity[];
}) {
  const [title, setTitle] = useState("");
  const [stageId, setStageId] = useState("");
  const [opportunityId, setOpportunityId] = useState("");
  const [notice, setNotice] = useState("");
  const [orderEditor, setOrderEditor] = useState<{ id?: string } | null>(null);
  const [dueAt, setDueAt] = useState("");
  const [notes, setNotes] = useState("");
  const [visitAt, setVisitAt] = useState("");
  const [visitDuration, setVisitDuration] = useState(30);
  const [visitNotes, setVisitNotes] = useState("");
  const utils = trpc.useUtils();
  const pipeline = trpc.commercial.pipeline.useQuery();
  const orderDrafts = trpc.commercial.contactOrderDrafts.useQuery({ contactId: id }, { staleTime: 30_000 });
  const rows: { stage_id: string; stage_name: string; position: number }[] = pipeline.data ?? [];
  const stages = [...new Map(rows.map(row => [row.stage_id, row])).values()]
    .sort((a, b) => a.position - b.position);
  const stage = stages.find(item => item.stage_id === stageId) ?? stages[0];
  const opportunity = opportunities.find(item => item.id === opportunityId);
  const number = whatsappNumber(phone);

  async function refresh(message: string) {
    setNotice(message);
    await Promise.all([
      utils.crm.customerProfile.invalidate({ id }),
      utils.commercial.pipeline.invalidate(),
      utils.commercial.contactOrderDrafts.invalidate({ contactId: id }),
    ]);
  }

  const create = trpc.commercial.createOpportunity.useMutation({
    onSuccess: async result => {
      if (!result?.id) {
        setNotice("A etapa selecionada não está mais disponível.");
        return;
      }
      setTitle("");
      setOpportunityId(result.id);
      await refresh("Card criado e vinculado ao cliente.");
    },
  });
  const quote = trpc.commercial.createQuote.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.commercial.quotes.invalidate(),
        refresh("Cotação criada e vinculada à oportunidade."),
      ]);
    },
  });
  const followup = trpc.operations.createFollowup.useMutation({
    onSuccess: async () => {
      setDueAt("");
      setNotes("");
      await Promise.all([
        utils.operations.followups.invalidate(),
        refresh("Follow-up agendado."),
      ]);
    },
  });
  const visit = trpc.radar.scheduleVisit.useMutation({
    onSuccess: async () => {
      setVisitAt("");
      setVisitNotes("");
      await Promise.all([
        utils.radar.routes.invalidate(),
        utils.radar.overview.invalidate(),
        refresh("Visita agendada no Radar Comercial."),
      ]);
    },
  });

  return <section className="settings-form">
    <h4>Ações comerciais</h4>
    <section className="customer-order-drafts">
      <header><div><h4>Pedidos do CRM</h4><p>Rascunhos vinculados a este cliente e, quando informado, à negociação.</p></div><button type="button" className="service-primary" onClick={() => setOrderEditor({})}>Novo pedido</button></header>
      {orderDrafts.isLoading && <p>Carregando pedidos…</p>}
      {orderDrafts.error && <p role="alert">{orderDrafts.error.message}</p>}
      {orderDrafts.data?.map(order => <article key={order.id}><div><strong>{order.crmReference}</strong><span>{order.opportunityTitle || "Sem negociação"} · {Number(order.total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span><small>{order.recordType === "existing" ? (order.externalOrderNumber ? `Número registrado ${order.externalOrderNumber} · origem ERP não confirmada` : "Registro legado · origem ERP não confirmada") : order.externalOrderNumber ? `Pedido ERP ${order.externalOrderNumber}` : "Rascunho local · sem aceite ERP"} · {new Date(order.updatedAt).toLocaleString("pt-BR")}</small></div>{order.recordType !== "existing" && order.status === "draft" && <button type="button" className="service-secondary" onClick={() => setOrderEditor({ id: order.id })}>Continuar rascunho</button>}</article>)}
      {!orderDrafts.isLoading && !orderDrafts.error && orderDrafts.data?.length === 0 && <p>Nenhum rascunho de pedido neste cadastro.</p>}
      {orderEditor && <OrderDraftEditor initialContact={{ id, displayName: contact.display_name, legalName: contact.legal_name, externalCode: contact.external_code, cnpj: contact.cnpj, city: contact.city, state: contact.state, phone: contact.phone, email: contact.email }} opportunities={opportunities} draftId={orderEditor.id} onClose={() => setOrderEditor(null)} onSaved={() => { void orderDrafts.refetch(); }} />}
    </section>
    <form onSubmit={event => {
      event.preventDefault();
      if (!stage || title.trim().length < 2 || create.isPending) return;
      setNotice("");
      create.mutate({ title: title.trim(), stageId: stage.stage_id, contactId: id, source: "perfil_cliente" });
    }}>
      <input aria-label="Título da oportunidade" placeholder="Título da oportunidade" value={title} onChange={event => setTitle(event.target.value)} />
      <select aria-label="Etapa do funil" value={stage?.stage_id ?? ""} onChange={event => setStageId(event.target.value)}>
        {!stage && <option value="">Nenhuma etapa disponível</option>}
        {stages.map(item => <option key={item.stage_id} value={item.stage_id}>{item.stage_name}</option>)}
      </select>
      <button className="service-primary" disabled={!stage || title.trim().length < 2 || create.isPending}>Criar card</button>
    </form>
    <form onSubmit={event => {
      event.preventDefault();
      if (!opportunity || quote.isPending) return;
      setNotice("");
      quote.mutate({ opportunityId: opportunity.id });
    }}>
      <select aria-label="Oportunidade da cotação" value={opportunity?.id ?? ""} onChange={event => setOpportunityId(event.target.value)}>
        <option value="">Selecione uma oportunidade</option>
        {opportunities.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
      <button className="service-primary" disabled={!opportunity || quote.isPending}>Criar cotação</button>
    </form>
    <form onSubmit={event => {
      event.preventDefault();
      const due = new Date(dueAt);
      if (!Number.isFinite(due.getTime()) || !notes.trim() || followup.isPending) return;
      setNotice("");
      followup.mutate({ contactId: id, dueAt: due.toISOString(), notes: notes.trim() });
    }}>
      <label>Data e hora do follow-up <input type="datetime-local" required value={dueAt} onChange={event => setDueAt(event.target.value)} /></label>
      <label>Próxima ação <textarea required maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
      <button className="service-primary" disabled={!dueAt || !notes.trim() || followup.isPending}>Criar follow-up</button>
    </form>
    <form onSubmit={event => {
      event.preventDefault();
      const appointment = new Date(`${visitAt}:00-03:00`);
      if (!Number.isFinite(appointment.getTime()) || visit.isPending) return;
      setNotice("");
      visit.mutate({ contactId: id, appointmentAt: appointment.toISOString(), durationMinutes: visitDuration, notes: visitNotes.trim() });
    }}>
      <label>Data e hora da visita (São Paulo) <input type="datetime-local" required value={visitAt} onChange={event => setVisitAt(event.target.value)} /></label>
      <label>Duração em minutos <input type="number" required min={5} max={480} value={visitDuration} onChange={event => setVisitDuration(event.target.valueAsNumber)} /></label>
      <label>Observações da visita <textarea maxLength={2000} value={visitNotes} onChange={event => setVisitNotes(event.target.value)} /></label>
      <button className="service-primary" disabled={!visitAt || visit.isPending}>Agendar visita</button>
    </form>
    {number && <a className="service-secondary" href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>}
    {pipeline.error && <p role="alert">{pipeline.error.message}</p>}
    {create.error && <p role="alert">{create.error.message}</p>}
    {quote.error && <p role="alert">{quote.error.message}</p>}
    {followup.error && <p role="alert">{followup.error.message}</p>}
    {visit.error && <p role="alert">{visit.error.message}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
