import { trpc } from "@/lib/trpc";
import React from "react";
import { Pencil, ShoppingCart } from "lucide-react";
import "../pipeline.css";
import OrderDraftEditor from "./OrderDraftEditor";

type Contact = {
  id: string;
  displayName: string;
  legalName?: string | null;
  externalCode?: string | null;
  cnpj?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  status?: string | null;
};

export default function Pipeline() {
  const query = trpc.commercial.pipeline.useQuery(undefined, { refetchInterval: 8000 });
  const orderSummaries = trpc.commercial.orderDraftSummaries.useQuery(undefined, { staleTime: 30_000 });
  const summaries = new Map((orderSummaries.data ?? []).map(row => [row.opportunityId, row]));
  const rows = query.data ?? [];
  const pipelineOptions: any[] = Array.from(new Map(rows.map((row: any) => [row.pipeline_id, row])).values());
  const [pipelineId, setPipelineId] = React.useState("");
  const currentPipelineId = pipelineId || pipelineOptions[0]?.pipeline_id || "";
  const visibleRows = rows.filter((row: any) => row.pipeline_id === currentPipelineId);
  const stages = Array.from(new Map(visibleRows.map((row: any) => [row.stage_id, row])).values())
    .sort((a: any, b: any) => a.position - b.position);
  const [dragged, setDragged] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [stageId, setStageId] = React.useState("");
  const [expandedOpportunityId, setExpandedOpportunityId] = React.useState<string | null>(null);
  const [editingOpportunity, setEditingOpportunity] = React.useState<any | null>(null);
  const [contactSearch, setContactSearch] = React.useState("");
  const [selectedContact, setSelectedContact] = React.useState<Contact | null>(null);
  const deferredSearch = React.useDeferredValue(contactSearch.trim());
  const contacts = trpc.crm.contacts.useQuery(
    { search: deferredSearch },
    { enabled: !selectedContact && deferredSearch.length >= 2, staleTime: 30_000 },
  );
  const move = trpc.commercial.moveOpportunity.useMutation({
    onSuccess: () => void query.refetch(),
    onError: error => window.alert(error.message),
  });
  const create = trpc.commercial.createOpportunity.useMutation({
    onSuccess: () => {
      setTitle("");
      setContactSearch("");
      setSelectedContact(null);
      void query.refetch();
    },
    onError: error => window.alert(error.message),
  });
  const selectContact = (contact: Contact) => {
    setSelectedContact(contact);
    setContactSearch(contact.displayName);
    if (!title.trim()) setTitle(`Cotação - ${contact.displayName}`);
  };
  const createCard = () => {
    const stage = stageId || (stages[0] as any)?.stage_id;
    if (title.trim() && stage) {
      create.mutate({
        title: title.trim(),
        stageId: stage,
        contactId: selectedContact?.id,
        source: selectedContact ? "cadastro" : "manual",
      });
    }
  };
  const drop = (stage: string) => {
    if (dragged) move.mutate({ id: dragged, stageId: stage });
    setDragged(null);
  };

  return <section className="service-content">
    <div className="service-hero">
      <div>
        <span className="service-kicker">PIPELINE COMERCIAL</span>
        <h2>Funil de oportunidades</h2>
        <p>Crie, arraste e mova cards entre as etapas. O histórico permanece vinculado ao cliente e à conversa.</p>
      </div>
      <div className="pipeline-actions"><select value={currentPipelineId} onChange={event => setPipelineId(event.target.value)}>{pipelineOptions.map((pipeline: any) => <option key={pipeline.pipeline_id} value={pipeline.pipeline_id}>{pipeline.pipeline_name}</option>)}</select><button className="service-secondary" onClick={() => void query.refetch()}>Atualizar</button></div>
    </div>
    <div className="pipeline-create">
      <div className="pipeline-contact-picker">
        <input
          value={contactSearch}
          onChange={event => { setContactSearch(event.target.value); setSelectedContact(null); }}
          placeholder="Buscar cliente por nome, código, CNPJ, telefone ou cidade"
          aria-label="Buscar cliente cadastrado"
        />
        {!selectedContact && deferredSearch.length >= 2 && <div className="pipeline-contact-results">
          {contacts.isFetching && <span className="pipeline-contact-empty">Buscando clientes…</span>}
          {!contacts.isFetching && contacts.data?.slice(0, 20).map(contact => <button
            type="button"
            key={contact.id}
            onClick={() => selectContact(contact as Contact)}
          >
            <strong>{contact.displayName}</strong>
            <small>{[
              contact.externalCode && `Cód. ${contact.externalCode}`,
              contact.cnpj && `CNPJ ${contact.cnpj}`,
              [contact.city, contact.state].filter(Boolean).join("/"),
            ].filter(Boolean).join(" · ")}</small>
          </button>)}
          {!contacts.isFetching && contacts.data?.length === 0 && <span className="pipeline-contact-empty">Nenhum cliente encontrado.</span>}
        </div>}
        {selectedContact && <div className="pipeline-selected-contact">
          <span>Cliente vinculado: <strong>{selectedContact.displayName}</strong></span>
          <button type="button" onClick={() => { setSelectedContact(null); setContactSearch(""); }}>Remover</button>
        </div>}
      </div>
      <input value={title} onChange={event => setTitle(event.target.value)} placeholder="Título da oportunidade" />
      <select value={stageId} onChange={event => setStageId(event.target.value)}>
        <option value="">Primeira etapa</option>
        {stages.map((stage: any) => <option key={stage.stage_id} value={stage.stage_id}>{stage.stage_name}</option>)}
      </select>
      <button className="service-primary" disabled={!title.trim() || create.isPending} onClick={createCard}>Criar card</button>
    </div>
    <div className="pipeline-board">
      {stages.map((stage: any) => <article
        className={`pipeline-column ${dragged ? "drop-target" : ""}`}
        key={stage.stage_id}
        onDragOver={event => event.preventDefault()}
        onDrop={() => drop(stage.stage_id)}
      >
        <header><strong>{stage.stage_name}</strong><span>{visibleRows.filter((row: any) => row.stage_id === stage.stage_id && row.id).length}</span></header>
        {visibleRows.filter((row: any) => row.stage_id === stage.stage_id && row.id).map((row: any) => {
          const expanded = expandedOpportunityId === row.id;
          const contactName = row.contact_name || row.title;
          const ownerName = row.owner_name || row.contact_seller;
          const stageName = String(stage.stage_name).toLocaleLowerCase("pt-BR");
          const cardTone = row.status === "closed"
            ? stageName.includes("ganh") || stageName.includes("contrat")
              ? "won"
              : stageName.includes("perd") ? "lost" : ""
            : "";
          return <article
          className={`opportunity-card${cardTone ? ` opportunity-card-${cardTone}` : ""}`}
          draggable
          key={row.id}
          onDragStart={event => {
            if ((event.target as HTMLElement).closest(".opportunity-card-edit,.opportunity-card-nodrag")) {
              event.preventDefault();
              return;
            }
            setDragged(row.id);
          }}
          onDragEnd={() => setDragged(null)}
          >
            <button
              type="button"
              className="opportunity-card-summary"
              aria-expanded={expanded}
              onClick={() => setExpandedOpportunityId(expanded ? null : row.id)}
              aria-label={`${expanded ? "Ocultar detalhes" : "Mostrar detalhes"} de ${contactName}`}
            >
              <span className="opportunity-card-avatars" aria-hidden="true">
                <span className="opportunity-card-avatar">{String(contactName).trim().slice(0, 1).toLocaleUpperCase("pt-BR") || "?"}</span>
                {ownerName && <span className="opportunity-card-avatar opportunity-card-avatar-owner">{String(ownerName).trim().slice(0, 1).toLocaleUpperCase("pt-BR") || "?"}</span>}
              </span>
              <span className="opportunity-card-name"><strong>{contactName}</strong>{summaries.get(row.id) && <small><ShoppingCart size={11} /> {summaries.get(row.id)?.count} pedido(s) CRM · {summaries.get(row.id)?.latestStatus === "draft" ? "rascunho" : summaries.get(row.id)?.latestStatus}</small>}</span>
            </button>
            {expanded && <div className="opportunity-card-details">
              <strong>{row.title}</strong>
              <small>{row.contact_name || "Sem cliente"}{row.contact_phone ? ` · ${row.contact_phone}` : ""}</small>
              {row.contact_cnpj && <small>CNPJ {row.contact_cnpj}</small>}
              {(row.owner_name || row.contact_seller) && <small>Responsável · {row.owner_name || row.contact_seller}</small>}
              {row.expected_value != null && <small>{Number(row.expected_value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</small>}
              {row.source && <small>Origem · {row.source}</small>}
              {row.conversation_id && <small>Conversa · {row.conversation_name || "WhatsApp"}</small>}
              <span>{row.next_action || "Definir próxima ação"}</span>
              <OpportunityOrders opportunity={{ id: row.id, title: row.title }} contact={row.contact_id ? { id: row.contact_id, displayName: row.contact_name || "Cliente", legalName: row.contact_legal_name, cnpj: row.contact_cnpj, phone: row.contact_phone } : null} />
            </div>}
            <button
              type="button"
              className="opportunity-card-edit"
              aria-label={`Editar oportunidade ${row.title}`}
              title="Editar oportunidade"
              onClick={() => setEditingOpportunity(row)}
            >
              <Pencil size={14} />
            </button>
          </article>;
        })}
      </article>)}
    </div>
    {editingOpportunity && <OpportunityEditor
      opportunity={editingOpportunity}
      onClose={() => setEditingOpportunity(null)}
      onSaved={() => {
        setEditingOpportunity(null);
        void query.refetch();
      }}
    />}
  </section>;
}

function OpportunityOrders({ opportunity, contact }: { opportunity: { id: string; title: string }; contact: Contact | null }) {
  const [editor, setEditor] = React.useState<{ id?: string } | null>(null);
  const query = trpc.commercial.opportunityOrderDrafts.useQuery({ opportunityId: opportunity.id }, { staleTime: 30_000 });
  const utils = trpc.useUtils();
  return <section className="opportunity-card-orders opportunity-card-nodrag">
    <header><div><strong>Pedidos</strong><small>Rascunhos salvos no CRM</small></div><button type="button" className="service-secondary" onClick={() => setEditor({})}>Novo pedido</button></header>
    {query.isLoading && <small>Carregando pedidos…</small>}
    {query.error && <small role="alert">{query.error.message}</small>}
    {query.data?.map(order => <article key={order.id}>
      <div><strong>{order.crmReference}</strong><small>{Number(order.total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · {order.recordType === "existing" ? "Registro legado" : `${order.itemCount} item(ns)`} · atualizado {new Date(order.updatedAt).toLocaleDateString("pt-BR")}</small><small>{order.recordType === "existing" ? (order.externalOrderNumber ? `Número registrado ${order.externalOrderNumber} · origem ERP não confirmada` : "Registro local legado · origem ERP não confirmada") : order.externalOrderNumber ? `Pedido ERP ${order.externalOrderNumber}` : "Sem aceite confirmado pelo ERP"}{order.integrationError ? ` · ${order.integrationError}` : ""}</small></div>
      {order.status === "draft" && <button type="button" className="service-secondary" onClick={() => setEditor({ id: order.id })}>Continuar rascunho</button>}
    </article>)}
    {!query.isLoading && !query.error && query.data?.length === 0 && <small>Nenhum pedido criado para esta negociação.</small>}
    {editor && <OrderDraftEditor initialContact={contact} initialOpportunity={opportunity} draftId={editor.id} onClose={() => setEditor(null)} onSaved={() => { void Promise.all([query.refetch(), utils.commercial.orderDraftSummaries.refetch()]); }} />}
  </section>;
}

function OpportunityEditor({ opportunity, onClose, onSaved }: { opportunity: any; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = React.useState(opportunity.title || "");
  const [ownerName, setOwnerName] = React.useState(opportunity.owner_name || "");
  const [nextAction, setNextAction] = React.useState(opportunity.next_action || "");
  const [expectedValue, setExpectedValue] = React.useState(opportunity.expected_value == null ? "" : String(opportunity.expected_value));
  const [contactSearch, setContactSearch] = React.useState(opportunity.contact_name || "");
  const [selectedContact, setSelectedContact] = React.useState<Contact | null>(() =>
    opportunity.contact_id
      ? { id: opportunity.contact_id, displayName: opportunity.contact_name || "Cliente vinculado" }
      : null
  );
  const deferredSearch = React.useDeferredValue(contactSearch.trim());
  const contacts = trpc.crm.contacts.useQuery(
    { search: deferredSearch },
    { enabled: !selectedContact && deferredSearch.length >= 2, staleTime: 30_000 },
  );
  const save = trpc.commercial.updateOpportunity.useMutation({
    onSuccess: onSaved,
  });
  const submit = () => {
    if (!title.trim()) return;
    const value = expectedValue.trim() ? Number(expectedValue) : null;
    if (value !== null && (!Number.isFinite(value) || value < 0)) return;
    save.mutate({
      id: opportunity.id,
      title: title.trim(),
      contactId: selectedContact?.id ?? null,
      ownerName,
      nextAction,
      expectedValue: value,
    });
  };
  return <div className="opportunity-editor-backdrop">
    <section className="opportunity-editor" role="dialog" aria-modal="true" aria-label="Editar oportunidade">
      <header><div><span className="service-kicker">FUNIL COMERCIAL</span><h2>Editar oportunidade</h2></div><button type="button" className="service-secondary" onClick={onClose}>Fechar</button></header>
      <label>Título<input value={title} onChange={event => setTitle(event.target.value)} maxLength={200} /></label>
      <label>Cliente
        <input value={contactSearch} onChange={event => { setContactSearch(event.target.value); setSelectedContact(null); }} placeholder="Buscar por nome, código, CNPJ ou cidade" />
      </label>
      {!selectedContact && deferredSearch.length >= 2 && <div className="opportunity-contact-results">
        {contacts.isFetching && <span>Buscando clientes…</span>}
        {!contacts.isFetching && contacts.data?.slice(0, 20).map(contact => <button type="button" key={contact.id} onClick={() => { setSelectedContact(contact as Contact); setContactSearch(contact.displayName); }}>
          <strong>{contact.displayName}</strong><small>{[contact.externalCode && `Cód. ${contact.externalCode}`, contact.cnpj && `CNPJ ${contact.cnpj}`, [contact.city, contact.state].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</small>
        </button>)}
        {!contacts.isFetching && contacts.data?.length === 0 && <span>Nenhum cliente encontrado.</span>}
      </div>}
      {selectedContact && <div className="opportunity-contact-selected"><span>Vinculado: <strong>{selectedContact.displayName}</strong></span><button type="button" onClick={() => { setSelectedContact(null); setContactSearch(""); }}>Remover vínculo</button></div>}
      {contacts.error && <p className="opportunity-editor-error">{contacts.error.message}</p>}
      <label>Responsável<input value={ownerName} onChange={event => setOwnerName(event.target.value)} maxLength={160} /></label>
      <label>Valor esperado<input type="number" min="0" step="0.01" value={expectedValue} onChange={event => setExpectedValue(event.target.value)} /></label>
      <label>Próxima ação<textarea value={nextAction} onChange={event => setNextAction(event.target.value)} maxLength={2000} /></label>
      {save.error && <p className="opportunity-editor-error">{save.error.message}</p>}
      <footer><button type="button" className="service-secondary" onClick={onClose}>Cancelar</button><button type="button" className="service-primary" disabled={save.isPending || title.trim().length < 2} onClick={submit}>{save.isPending ? "Salvando..." : "Salvar alterações"}</button></footer>
    </section>
  </div>;
}
