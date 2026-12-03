import { trpc } from "@/lib/trpc";
import {
  Archive, Bot, BriefcaseBusiness, Check, CircleUserRound, Clock3, FilePlus2,
  Filter, Inbox, MessageCircle, MessageSquareText, Paperclip, Plus, RefreshCcw,
  Search, Send, Smile, Sparkles, StickyNote, Tag, UserRoundCheck, UsersRound, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import CreateCardDialog from "./CreateCardDialog";
import "../conversations-workspace.css";

type Status = "open" | "waiting" | "closed";
type Scope = "mine" | "team";

export default function ConversationsWorkspace() {
  const [status, setStatus] = useState<Status>("open");
  const [scope, setScope] = useState<Scope>("mine");
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [detailTab, setDetailTab] = useState<"messages" | "notes">("messages");
  const [transferOpen, setTransferOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [creatingCard, setCreatingCard] = useState(false);
  const pictureRefreshStarted = useRef(false);

  const me = trpc.auth.me.useQuery().data;
  const conversations = trpc.conversations.list.useQuery(
    { status, scope },
    { refetchInterval: 4_000, enabled: scope === "mine" },
  );
  const teamDirectory = trpc.conversations.teamDirectory.useQuery(undefined, {
    enabled: scope === "team",
    staleTime: 60_000,
  });
  const availableTags = trpc.conversations.availableTags.useQuery();
  const rows = scope === "mine" && Array.isArray(conversations.data) ? conversations.data : [];
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    if (!term) return rows;
    return rows.filter((row: any) =>
      `${row.displayName ?? ""} ${row.phone ?? ""} ${row.lastMessageText ?? ""} ${row.contactName ?? ""} ${row.customerCode ?? ""}`
        .toLocaleLowerCase("pt-BR").includes(term)
    );
  }, [rows, search]);
  const active = scope === "mine" ? filtered.find((row: any) => row.id === selected) ?? filtered[0] ?? null : null;

  useEffect(() => {
    const next = active?.id ?? null;
    if (selected !== next) setSelected(next);
  }, [active?.id, selected]);
  useEffect(() => {
    setTransferOpen(false);
    setTagOpen(false);
  }, [active?.id, status]);

  const messages = trpc.conversations.messages.useQuery(
    { externalKey: active?.externalKey || "" },
    { enabled: Boolean(active?.externalKey), refetchInterval: 4_000 }
  );
  const notes = trpc.conversations.notes.useQuery(
    { conversationId: active?.id || "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(active?.id) }
  );
  const departments = trpc.conversations.departments.useQuery();
  const refresh = () => {
    void conversations.refetch();
    if (active?.externalKey) void messages.refetch();
    if (active?.id) void notes.refetch();
  };
  const send = trpc.evolution.sendText.useMutation({ onSuccess: refresh });
  const setConversationStatus = trpc.conversations.setStatus.useMutation({ onSuccess: () => { setSelected(null); refresh(); } });
  const setPriority = trpc.conversations.setPriority.useMutation({ onSuccess: refresh });
  const markRead = trpc.conversations.markRead.useMutation({ onSuccess: () => void conversations.refetch() });
  const addNote = trpc.conversations.addNote.useMutation({ onSuccess: () => void notes.refetch() });
  const suggest = trpc.ai.processConversation.useMutation({ onSuccess: (result: any) => setMessage(result.reply || "") });
  const refreshPictures = trpc.conversations.refreshProfilePictures.useMutation({ onSuccess: () => void conversations.refetch() });
  const assignTag = trpc.conversations.assignTag.useMutation({ onSuccess: refresh });
  const removeTag = trpc.conversations.removeTag.useMutation({ onSuccess: refresh });
  const createTag = trpc.conversations.createAndAssignTag.useMutation({ onSuccess: () => { refresh(); void availableTags.refetch(); } });

  useEffect(() => {
    if (!conversations.isSuccess || pictureRefreshStarted.current) return;
    pictureRefreshStarted.current = true;
    refreshPictures.mutate({ limit: 20 });
  }, [conversations.isSuccess]);

  const sendMessage = () => {
    const text = message.trim();
    if (!active || !text || send.isPending) return;
    send.mutate(
      { number: active.conversationType === "group" ? active.externalKey : active.phone, text },
      { onSuccess: () => setMessage(current => current.trim() === text ? "" : current) }
    );
  };
  const select = (row: any) => {
    setSelected(row.id);
    setDetailTab("messages");
    markRead.mutate({ id: row.id });
  };
  const changeQueue = (value: Status) => {
    setSelected(null);
    setStatus(value);
  };

  return <section className="conversation-workspace">
    <aside className="conversation-inbox">
      <div className="inbox-scope">
        <button className={scope === "mine" ? "active" : ""} onClick={() => { setSelected(null); setScope("mine"); }}><Inbox size={17}/>Minha fila <b>{rows.length}</b></button>
        <button className={scope === "team" ? "active" : ""} onClick={() => { setSelected(null); setScope("team"); }}><UsersRound size={17}/>Equipe</button>
      </div>
      {scope === "mine" ? <>
        <div className="inbox-toolbar">
          <button title="Filtros"><Filter size={18}/></button>
          <label><Search size={18}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar conversa ou cliente"/></label>
          <button title="Atualizar conversas e fotos" disabled={refreshPictures.isPending} onClick={() => { void conversations.refetch(); refreshPictures.mutate({ limit: 30 }); }}><RefreshCcw size={18}/></button>
        </div>
        <div className="inbox-status-tabs">
          {([['open', 'Entrada'], ['waiting', 'Esperando'], ['closed', 'Finalizados']] as const).map(([value, label]) =>
            <button key={value} className={status === value ? "active" : ""} onClick={() => changeQueue(value)}><i/>{label}</button>
          )}
        </div>
        <div className="inbox-count">{filtered.length} conversas · última mensagem</div>
        {conversations.error && <div className="inbox-error">Não foi possível carregar esta fila. <button onClick={() => void conversations.refetch()}>Tentar novamente</button></div>}
        <div className="inbox-list">
          {filtered.map((row: any) => <button key={row.id} className={`inbox-conversation ${active?.id === row.id ? "active" : ""} ${row.slaState === "overdue" ? "overdue" : ""}`} onClick={() => select(row)}>
            <ConversationAvatar url={row.profilePictureUrl} label={row.displayName || row.phone}/>
            <span className="inbox-conversation-copy">
              <strong title={row.contactName || row.displayName || row.phone}>{row.contactName || row.displayName || row.phone}</strong>
              <small title={row.lastMessageText || "Sem conteúdo"}>{row.lastMessageText || "Sem conteúdo"}</small>
              <em>{row.departmentName || "Geral"}{row.contactCity ? ` · ${row.contactCity}/${row.contactState}` : ""}</em>
              <ConversationTagChips tags={safeArray(row.tags)} limit={2}/>
            </span>
            <span className="inbox-meta"><time>{formatTime(row.lastMessageAt)}</time>{row.unreadCount > 0 && <b>{row.unreadCount}</b>}<i className={`priority ${row.priority}`}/></span>
          </button>)}
          {!conversations.isLoading && !conversations.error && !filtered.length && <EmptyInbox/>}
        </div>
      </> : <TeamDirectoryPanel
        departments={safeArray(teamDirectory.data)}
        loading={teamDirectory.isLoading}
        error={teamDirectory.error?.message}
        onRetry={() => void teamDirectory.refetch()}
      />}
    </aside>
    <main className="conversation-stage">{scope === "team" ? <TeamDirectoryStage/> : active ? <>
      <header className="conversation-stage-header">
        <div className="conversation-identity"><ConversationAvatar url={active.profilePictureUrl} label={active.displayName || active.phone}/><div><strong>{active.contactName || active.displayName || active.phone}</strong><small>{active.phone} · {active.departmentName || "Geral"}</small></div></div>
        <div className="conversation-stage-actions">
          <button title="Criar card" onClick={() => setCreatingCard(true)}><BriefcaseBusiness size={19}/></button>
          <button title={status === "waiting" ? "Retomar" : "Colocar em espera"} onClick={() => setConversationStatus.mutate({ id: active.id, status: status === "waiting" ? "open" : "waiting" })}><Clock3 size={19}/></button>
          <button title={status === "closed" ? "Reabrir" : "Finalizar"} onClick={() => setConversationStatus.mutate({ id: active.id, status: status === "closed" ? "open" : "closed" })}><Check size={20}/></button>
          <button title="Transferir" onClick={() => setTransferOpen(value => !value)}><UserRoundCheck size={19}/></button>
          <select aria-label="Prioridade" value={active.priority || "normal"} onChange={event => setPriority.mutate({ id: active.id, priority: event.target.value as any })}><option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option></select>
        </div>
      </header>
      <div className="conversation-context-bar">
        <span className={`conversation-status ${status}`}>{status === "open" ? "Entrada" : status === "waiting" ? "Esperando" : "Finalizada"}</span>
        {active.contactId ? <button><CircleUserRound size={16}/>{active.customerCode ? `${active.customerCode} · ` : ""}{active.contactName}</button> : <span className="unlinked-contact">Contato ainda não vinculado a um cliente</span>}
        <TagEditor
          open={tagOpen}
          onToggle={() => setTagOpen(value => !value)}
          assigned={safeArray(active.tags)}
          available={safeArray(availableTags.data)}
          pending={assignTag.isPending || removeTag.isPending || createTag.isPending}
          onAssign={tagId => assignTag.mutate({ conversationId: active.id, tagId })}
          onRemove={tagId => removeTag.mutate({ conversationId: active.id, tagId })}
          onCreate={(name, color) => createTag.mutate({ conversationId: active.id, name, color })}
        />
        <span>{slaText(active)}</span>
      </div>
      {transferOpen && <TransferPanel conversation={active} departments={safeArray(departments.data)} onClose={() => setTransferOpen(false)} onDone={() => { setTransferOpen(false); refresh(); }}/>} 
      <div className="conversation-content-tabs"><button className={detailTab === "messages" ? "active" : ""} onClick={() => setDetailTab("messages")}><MessageCircle size={17}/>Mensagens</button><button className={detailTab === "notes" ? "active" : ""} onClick={() => setDetailTab("notes")}><StickyNote size={17}/>Notas <b>{safeArray(notes.data).length}</b></button></div>
      {detailTab === "messages" ? <MessageTimeline rows={safeArray(messages.data)}/> : <NotesPanel rows={safeArray(notes.data)} onAdd={body => addNote.mutate({ conversationId: active.id, body, authorName: me?.name || me?.email || undefined })}/>} 
      {detailTab === "messages" && <div className="conversation-composer">
        <div className="composer-suggestion"><button disabled={suggest.isPending || active.aiMode === "manual"} onClick={() => suggest.mutate({ conversationId: active.id })}><Sparkles size={15}/>{suggest.isPending ? "Analisando conversa..." : "Sugerir resposta"}</button></div>
        <textarea value={message} onChange={event => setMessage(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder="Digite sua mensagem ou arraste um arquivo..."/>
        {send.error && <div className="composer-error">Mensagem não enviada: {send.error.message}</div>}
        <div className="composer-tools"><div><button title="Anexar"><Paperclip size={19}/></button><button title="Resposta rápida"><MessageSquareText size={19}/></button><button title="Emoji"><Smile size={19}/></button><span className={active.aiMode === "manual" ? "manual" : "assist"}><Bot size={16}/>{active.aiMode === "manual" ? "Manual" : "IA assistida"}</span></div><button className="composer-send" disabled={!message.trim() || send.isPending} onClick={sendMessage}><Send size={19}/></button></div>
      </div>}
      {creatingCard && <CreateCardDialog conversation={active} onClose={() => setCreatingCard(false)}/>} 
    </> : <EmptyStage/>}</main>
  </section>;
}

function TeamDirectoryPanel({ departments, loading, error, onRetry }: { departments:any[]; loading:boolean; error?:string; onRetry:()=>void }) {
  return <div className="team-directory">
    <header><strong>Contatos da equipe</strong><small>Abra um departamento para ver seus membros.</small></header>
    {loading && <p className="team-directory-state">Carregando equipe…</p>}
    {error && <p className="team-directory-state" role="alert">Não foi possível carregar a equipe. {error} <button type="button" onClick={onRetry}>Tentar novamente</button></p>}
    {!loading && !error && !departments.length && <p className="team-directory-state">Nenhum departamento ou membro ativo cadastrado.</p>}
    {!loading && !error && departments.map(department => {
      const members = safeArray(department.members);
      return <details className="team-department" key={department.id}>
        <summary><span>{department.name}</span><b>{members.length}</b></summary>
        <div className="team-department-members">
          {members.map((member:any) => <article key={member.id}>
            <strong>{member.name || member.email || "Membro da equipe"}</strong>
            <small>{member.role === "admin" ? "Administrador" : member.role === "supervisor" ? "Supervisor" : "Operador"}</small>
            {member.email && <a href={`mailto:${member.email}`}>{member.email}</a>}
            {member.phone && <a href={`tel:${String(member.phone).replace(/[^\d+]/g, "")}`}>{member.phone}</a>}
          </article>)}
          {!members.length && <p>Nenhum membro ativo vinculado.</p>}
        </div>
      </details>;
    })}
  </div>;
}

function TeamDirectoryStage() {
  return <div className="empty-conversation-stage team-directory-stage">
    <span><UsersRound size={38}/></span>
    <h2>Equipe</h2>
    <p>Consulte os contatos da equipe nos departamentos ao lado.</p>
  </div>;
}

function ConversationAvatar({ url, label }: { url?: string | null; label: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  return url && !failed ? <img src={url} alt="" onError={() => setFailed(true)}/> : <span className="inbox-avatar">{initials(label)}</span>;
}

function ConversationTagChips({ tags, limit = 3 }: { tags: any[]; limit?: number }) {
  if (!tags.length) return null;
  return <span className="conversation-tags">{tags.slice(0, limit).map(tag => <span className="conversation-tag-chip" style={{ "--tag-color": tag.color || "#5278e9" } as React.CSSProperties} key={tag.id}>{tag.name}</span>)}{tags.length > limit && <span className="conversation-tag-more">+{tags.length - limit}</span>}</span>;
}

function TagEditor({ open, onToggle, assigned, available, pending, onAssign, onRemove, onCreate }: { open:boolean; onToggle:()=>void; assigned:any[]; available:any[]; pending:boolean; onAssign:(id:string)=>void; onRemove:(id:string)=>void; onCreate:(name:string,color:string)=>void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#5278e9");
  const assignedIds = new Set(assigned.map(tag => tag.id));
  return <div className="conversation-tag-editor">
    <button className="conversation-tag-trigger" onClick={onToggle}><Tag size={15}/>{assigned.length ? <ConversationTagChips tags={assigned}/> : "Adicionar etiqueta"}</button>
    {open && <div className="conversation-tag-popover">
      <header><strong>Etiquetas da conversa</strong><button onClick={onToggle}><X size={16}/></button></header>
      <div className="conversation-tag-options">{available.map(tag => <button key={tag.id} disabled={pending} className={assignedIds.has(tag.id) ? "selected" : ""} onClick={() => assignedIds.has(tag.id) ? onRemove(tag.id) : onAssign(tag.id)}><i style={{ background: tag.color || "#5278e9" }}/><span>{tag.name}</span>{assignedIds.has(tag.id) && <Check size={15}/>}</button>)}</div>
      <form onSubmit={event => { event.preventDefault(); if (name.trim()) { onCreate(name.trim(), color); setName(""); } }}><input value={name} onChange={event => setName(event.target.value)} placeholder="Nova etiqueta" maxLength={80}/><input type="color" value={color} onChange={event => setColor(event.target.value)}/><button disabled={!name.trim() || pending} title="Criar e aplicar"><Plus size={17}/></button></form>
    </div>}
  </div>;
}

function MessageTimeline({ rows }: { rows: any[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [rows.length]);
  return <div className="message-timeline">{rows.map(row => <div className={`message-row ${row.direction}`} key={row.id}><article>{row.messageType === "image" && row.mediaUrl ? <img src={row.mediaUrl} alt="Imagem"/> : row.messageType === "video" && row.mediaUrl ? <video src={row.mediaUrl} controls/> : row.messageType === "audio" && row.mediaUrl ? <audio src={row.mediaUrl} controls/> : <p>{row.reactionEmoji ? `Reação: ${row.reactionEmoji}` : row.body || "Evento sem texto"}</p>}<time>{formatTime(row.createdAt)}</time></article></div>)}<div ref={end}/></div>;
}

function NotesPanel({ rows, onAdd }: { rows:any[]; onAdd:(body:string)=>void }) {
  const [body, setBody] = useState("");
  return <div className="notes-panel"><form onSubmit={event => { event.preventDefault(); if (body.trim()) { onAdd(body.trim()); setBody(""); } }}><textarea value={body} onChange={event => setBody(event.target.value)} placeholder="Registre uma nota interna sobre este atendimento"/><button className="service-primary" disabled={!body.trim()}><FilePlus2 size={17}/>Adicionar nota</button></form><div>{rows.map(row => <article key={row.id}><header><strong>{row.authorName || "Equipe ABR"}</strong><time>{new Date(row.createdAt).toLocaleString("pt-BR")}</time></header><p>{row.body}</p></article>)}{!rows.length && <p className="notes-empty">Nenhuma nota interna nesta conversa.</p>}</div></div>;
}

function TransferPanel({ conversation, departments, onClose, onDone }: { conversation:any; departments:any[]; onClose:()=>void; onDone:()=>void }) {
  const members = departments.flatMap(department => safeArray(department.members).map((member:any) => ({ ...member, department: department.name })));
  const [assignedTo, setAssignedTo] = useState("");
  const [reason, setReason] = useState("");
  const transfer = trpc.conversations.transfer.useMutation({ onSuccess: onDone });
  return <div className="transfer-popover"><header><strong>Transferir atendimento</strong><button onClick={onClose}><X size={18}/></button></header><select value={assignedTo} onChange={event => setAssignedTo(event.target.value)}><option value="">Selecione o atendente</option>{members.map((member:any) => <option value={member.email} key={`${member.department}-${member.id}`}>{member.department} · {member.name}</option>)}</select><textarea value={reason} onChange={event => setReason(event.target.value)} placeholder="Motivo da transferência"/><button className="service-primary" disabled={!assignedTo || reason.trim().length < 3 || transfer.isPending} onClick={() => transfer.mutate({ id: conversation.id, assignedTo, reason: reason.trim() })}>Confirmar transferência</button></div>;
}

function EmptyInbox() { return <div className="empty-inbox"><Archive size={28}/><strong>Nenhuma conversa nesta fila</strong><span>Novas mensagens aparecerão aqui.</span></div>; }
function EmptyStage() { return <div className="empty-conversation-stage"><span><MessageCircle size={42}/></span><h2>Selecione uma conversa</h2><p>Escolha um atendimento para ver mensagens, dados do cliente e ações comerciais.</p></div>; }
function safeArray(value: unknown): any[] { return Array.isArray(value) ? value : []; }
function initials(value = "") { return value.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "AB"; }
function formatTime(value: any) { if (!value) return ""; const date = new Date(value), today = new Date(); return date.toDateString() === today.toDateString() ? date.toLocaleTimeString("pt-BR", { hour:"2-digit", minute:"2-digit" }) : date.toLocaleDateString("pt-BR", { day:"2-digit", month:"2-digit" }); }
function slaText(row: any) { if (row.status === "closed") return "Atendimento encerrado"; const due = row.firstRespondedAt ? row.resolutionDueAt : row.firstResponseDueAt; if (!due) return "SLA não calculado"; const minutes = Math.ceil((new Date(due).getTime() - Date.now()) / 60_000); if (minutes < 0) return `SLA vencido há ${Math.abs(minutes)} min`; if (minutes < 60) return `${minutes} min para o SLA`; return `${Math.ceil(minutes / 60)} h para o SLA`; }
