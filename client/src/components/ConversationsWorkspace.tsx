import { trpc } from "@/lib/trpc";
import {
  Archive, Bot, BriefcaseBusiness, CalendarClock, Check, CircleUserRound, Clock3, FilePlus2, Trash2,
  Filter, Inbox, MessageCircle, MessageSquareText, Paperclip, Plus, RefreshCcw,
  Search, Send, Smile, Sparkles, StickyNote, Star, Tag, UserRoundCheck, UsersRound, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import CreateCardDialog from "./CreateCardDialog";
import "../conversations-workspace.css";
import "../conversation-sort.css";

type Status = "open" | "waiting" | "closed";
type Scope = "mine" | "team" | "contacts";
type ConversationSortOrder = "newest" | "oldest";
type WhatsAppContactSnapshot = { configured: boolean; instanceName: string | null; full: boolean; cursor: string | null; contacts: any[] };

function readWhatsAppContactCache(profileId: number): WhatsAppContactSnapshot | null {
  try {
    const raw = localStorage.getItem(`crm-whatsapp-contacts:v1:${profileId}`);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    return cached && Array.isArray(cached.contacts) ? cached : null;
  } catch { return null; }
}

function mergeWhatsAppContacts(existing: any[], updates: any[]) {
  const byId = new Map(existing.map(contact => [contact.id, contact]));
  for (const contact of updates) byId.set(contact.id, { ...byId.get(contact.id), ...contact });
  return [...byId.values()].sort((left, right) => String(left.name || "").localeCompare(String(right.name || ""), "pt-BR"));
}

export default function ConversationsWorkspace({ initialScope = "mine", initialPhone, onOpenContact }: { initialScope?: Scope; initialPhone?: string; onOpenContact?: (phone: string) => void }) {
  const [status, setStatus] = useState<Status>("open");
  const [scope, setScope] = useState<Scope>(initialScope);
  const [teamInstance, setTeamInstance] = useState<string | undefined>();
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([]);
  const [contactCache, setContactCache] = useState<{ profileId: number | null; data: WhatsAppContactSnapshot | null }>({ profileId: null, data: null });
  const [contactCursor, setContactCursor] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [detailTab, setDetailTab] = useState<"messages" | "notes">("messages");
  const [transferOpen, setTransferOpen] = useState(false);
  const [callbackOpen, setCallbackOpen] = useState(false);
  const [callbackTitle, setCallbackTitle] = useState("Retornar contato");
  const [callbackDueAt, setCallbackDueAt] = useState("");
  const [tagOpen, setTagOpen] = useState(false);
  const [creatingCard, setCreatingCard] = useState(false);
  const [sortOrder, setSortOrder] = useState<ConversationSortOrder>(() =>
    localStorage.getItem("crm-conversations-sort-order") === "oldest" ? "oldest" : "newest"
  );
  const pictureRefreshStarted = useRef(false);
  useEffect(() => { localStorage.setItem("crm-conversations-sort-order", sortOrder); }, [sortOrder]);
  useEffect(() => { setScope(initialScope); setSelected(null); setTeamInstance(undefined); if (initialPhone) setSearch(initialPhone); }, [initialScope, initialPhone]);
  useEffect(() => { if (scope !== "contacts" || !onOpenContact) return; const handler = (event: MouseEvent) => { const row = (event.target as HTMLElement).closest<HTMLButtonElement>(".contact-directory-row"); const phone = row?.innerText.match(/\d{8,}/)?.[0]; if (phone) onOpenContact(phone); }; document.addEventListener("click", handler); return () => document.removeEventListener("click", handler); }, [scope, onOpenContact]);

  const me = trpc.auth.me.useQuery().data;
  const safetyMetrics = trpc.ai.safetyMetrics.useQuery(undefined, { enabled: me?.role === "admin", refetchInterval: 30_000 });
  const aiAssignment = trpc.ai.myAssignment.useQuery(undefined,{enabled:scope==='mine'});
  const toggleAi = trpc.ai.setMyActivation.useMutation({onSuccess:()=>void aiAssignment.refetch(),onError:error=>window.alert(error.message)});
  const conversations = trpc.conversations.list.useQuery(
    { status, scope: scope === "contacts" ? "mine" : scope, instanceName: teamInstance, sortOrder },
    { refetchInterval: query => query.state.data ? 15_000 : 5_000, refetchIntervalInBackground: false, staleTime: 5_000, enabled: scope === "mine" || Boolean(teamInstance) },
  );
  const teamDirectory = trpc.conversations.teamDirectory.useQuery(undefined, {
    enabled: scope === "team",
    staleTime: 60_000,
  });
  useEffect(() => {
    if (!me?.id) { setContactCache({ profileId: null, data: null }); setContactCursor(undefined); return; }
    const cached = readWhatsAppContactCache(me.id);
    setContactCache({ profileId: me.id, data: cached });
    setContactCursor(cached?.cursor ?? undefined);
  }, [me?.id]);
  const whatsappContacts = trpc.crm.whatsappContacts.useQuery(
    { profileId: me?.id ?? 0, since: contactCursor },
    { enabled: scope === "contacts" && Boolean(me?.id) && contactCache.profileId === me?.id,
      staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false, refetchInterval: 60_000 },
  );
  useEffect(() => {
    const update = whatsappContacts.data as WhatsAppContactSnapshot | undefined;
    if (!update || !me?.id) return;
    const existing = contactCache.profileId === me.id ? contactCache.data : null;
    const merged = update.full || !existing
      ? update
      : { ...update, contacts: mergeWhatsAppContacts(existing.contacts, update.contacts) };
    setContactCache({ profileId: me.id, data: merged });
    if (update.cursor && update.cursor !== contactCursor) setContactCursor(update.cursor);
    try { localStorage.setItem(`crm-whatsapp-contacts:v1:${me.id}`, JSON.stringify(merged)); } catch { /* the server cache remains authoritative */ }
  }, [whatsappContacts.data, me?.id]);
  const displayedWhatsAppContacts = contactCache.profileId === me?.id ? contactCache.data : null;
  const availableTags = trpc.conversations.availableTags.useQuery();
  const rows = Array.isArray(conversations.data) ? conversations.data : [];
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    if (!term) return rows;
    return rows.filter((row: any) =>
      `${row.displayName ?? ""} ${row.phone ?? ""} ${row.lastMessageText ?? ""} ${row.contactName ?? ""} ${row.customerCode ?? ""}`
        .toLocaleLowerCase("pt-BR").includes(term)
    );
  }, [rows, search]);
  const active = scope !== "contacts" ? filtered.find((row: any) => row.id === selected) ?? filtered[0] ?? null : null;

  useEffect(() => {
    const next = active?.id ?? null;
    if (selected !== next) setSelected(next);
  }, [active?.id, selected]);
  useEffect(() => {
    setTransferOpen(false);
    setTagOpen(false);
  }, [active?.id, status]);

  const messages = trpc.conversations.messages.useQuery(
    { conversationId: active?.id || "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(active?.id), staleTime: 3_000, refetchInterval: 5_000, refetchIntervalInBackground: false }
  );
  const notes = trpc.conversations.notes.useQuery(
    { conversationId: active?.id || "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(active?.id) }
  );
  const departments = trpc.conversations.departments.useQuery();
  const callbacks = trpc.conversations.callbacks.useQuery({ id: active?.id || "00000000-0000-0000-0000-000000000000" }, { enabled: Boolean(active?.id), staleTime: 15_000 });
  const refresh = () => {
    void conversations.refetch();
    if (active?.id) void messages.refetch();
    if (active?.id) void notes.refetch();
    if (active?.id) void callbacks.refetch();
  };
  const send = trpc.evolution.sendText.useMutation({ onSuccess: refresh });
  const setConversationStatus = trpc.conversations.setStatus.useMutation({ onSuccess: () => { setSelected(null); refresh(); }, onError: error => window.alert(`Não foi possível atualizar o atendimento: ${error.message}`) });
  const setAutomationState = trpc.conversations.setAutomationState.useMutation({ onSuccess: refresh, onError: error => window.alert(`Não foi possível alterar a automação: ${error.message}`) });
  const deleteMany = trpc.conversations.deleteMany.useMutation({ onSuccess: result => { setSelectedConversationIds([]); setSelected(null); void conversations.refetch(); window.alert(`${result.deleted} conversa(s) apagada(s).`); }, onError: error => window.alert(`Não foi possível apagar as conversas: ${error.message}`) });
  const setPriority = trpc.conversations.setPriority.useMutation({ onSuccess: refresh });
  const markRead = trpc.conversations.markRead.useMutation({ onSuccess: () => void conversations.refetch() });
  const addNote = trpc.conversations.addNote.useMutation({ onSuccess: () => void notes.refetch() });
  const suggest = trpc.ai.processConversation.useMutation({ onSuccess: (result: any) => setMessage(result.reply || "") });
  const refreshPictures = trpc.conversations.refreshProfilePictures.useMutation({ onSuccess: () => void conversations.refetch() });
  const triggerNps = trpc.conversations.triggerNps.useMutation({ onSuccess: (result: any) => { if (!result.triggered) window.alert("Não há fluxo NPS publicado com gatilho NPS manual. Configure e publique um em Bots."); else window.alert("Automação NPS iniciada."); refresh(); }, onError: error => window.alert(error.message) });
  const assignTag = trpc.conversations.assignTag.useMutation({ onSuccess: refresh });
  const removeTag = trpc.conversations.removeTag.useMutation({ onSuccess: refresh });
  const createTag = trpc.conversations.createAndAssignTag.useMutation({ onSuccess: () => { refresh(); void availableTags.refetch(); } });
  const scheduleCallback = trpc.conversations.scheduleCallback.useMutation({ onSuccess: () => { setCallbackOpen(false); setCallbackTitle("Retornar contato"); void callbacks.refetch(); }, onError: error => window.alert(`NÃ£o foi possÃ­vel agendar o retorno: ${error.message}`) });
  const completeCallback = trpc.conversations.completeCallback.useMutation({ onSuccess: () => void callbacks.refetch(), onError: error => window.alert(error.message) });

  useEffect(() => {
    if (!conversations.isSuccess || pictureRefreshStarted.current) return;
    pictureRefreshStarted.current = true;
    refreshPictures.mutate({ limit: 20 });
  }, [conversations.isSuccess]);

  const sendMessage = () => {
    const text = message.trim();
    if (!active || !text || send.isPending) return;
    send.mutate(
      { conversationId: active.id, text },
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
    setSelectedConversationIds([]);
    setStatus(value);
  };
  const selectAllVisible = (checked: boolean) => setSelectedConversationIds(checked ? filtered.map((row: any) => row.id) : []);
  const deleteSelected = () => {
    if (!selectedConversationIds.length || deleteMany.isPending) return;
    if (!window.confirm(`Apagar permanentemente ${selectedConversationIds.length} conversa(s), incluindo mensagens e histórico?`)) return;
    deleteMany.mutate({ ids: selectedConversationIds });
  };

  return <section className={`conversation-workspace ${scope === "contacts" ? "contacts-mode" : ""}`}>
    {scope !== "contacts" && <aside className="conversation-inbox">
      <div className="inbox-scope">
        <><button className={scope === "mine" ? "active" : ""} onClick={() => { setSelected(null); setTeamInstance(undefined); setScope("mine"); }}><Inbox size={17}/>Minha fila <b>{scope === "mine" ? rows.length : ""}</b></button><button className={scope === "team" ? "active" : ""} onClick={() => { setSelected(null); setScope("team"); }}><UsersRound size={17}/>Equipe</button></>
        <button type="button" className="ai-profile-toggle" role="switch" aria-checked={Boolean(aiAssignment.data?.enabled)} aria-label="Atendimento automático por IA" disabled={toggleAi.isPending} title={aiAssignment.data?.agentName || 'Nenhum agente atribuído'} onClick={() => { if (aiAssignment.isLoading) return; if (aiAssignment.error) { window.alert(`Não foi possível consultar seu agente: ${aiAssignment.error.message}`); return; } if (!aiAssignment.data?.agentId) { window.alert('Nenhum agente foi atribuído ao seu perfil. Em Agentes de IA, um administrador deve criar, publicar e atribuir um agente antes de ativar o atendimento.'); return; } toggleAi.mutate({enabled: !aiAssignment.data.enabled}); }}><span className={`ai-switch-indicator ${aiAssignment.data?.enabled ? 'on' : ''}`} aria-hidden="true"/><span>IA {aiAssignment.data?.enabled ? 'ligada' : 'desligada'}</span></button>
      </div>
      {me?.role === "admin" && safetyMetrics.data && <div className="ai-safety-metrics" aria-label="Indicadores de segurança da automação"><span>IA 24h <b>{safetyMetrics.data.processed}</b></span><span>Bloqueios humanos <b>{safetyMetrics.data.blockedByHuman}</b></span><span>Grupos ignorados <b>{safetyMetrics.data.ignoredGroups}</b></span><span>Duplicadas <b>{safetyMetrics.data.duplicateAttempts}</b></span><span>Canceladas <b>{safetyMetrics.data.canceled}</b></span><span>Pausadas <b>{safetyMetrics.data.pausedConversations}</b></span></div>}
      {scope === "mine" ? <>
        <div className="inbox-toolbar">
          <button title="Filtros"><Filter size={18}/></button>
          <label><Search size={18}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar conversa ou cliente"/></label>
          <select aria-label="Ordenar conversas" value={sortOrder} onChange={event => setSortOrder(event.target.value as ConversationSortOrder)}><option value="newest">Mais recentes</option><option value="oldest">Mais antigas</option></select>
          <button title="Atualizar conversas e fotos" disabled={refreshPictures.isPending} onClick={() => { void conversations.refetch(); refreshPictures.mutate({ limit: 30 }); }}><RefreshCcw size={18}/></button>
        </div>
        <div className="inbox-status-tabs">
          {([['open', 'Entrada'], ['waiting', 'Esperando'], ['closed', 'Finalizados']] as const).map(([value, label]) =>
            <button key={value} className={status === value ? "active" : ""} onClick={() => changeQueue(value)}><i/>{label}</button>
          )}
        </div>
        <div className="inbox-count">{filtered.length} conversas · última mensagem</div>
        {me?.role === "admin" && <div className="conversation-bulk-actions"><label><input type="checkbox" checked={filtered.length > 0 && filtered.every((row: any) => selectedConversationIds.includes(row.id))} onChange={event => selectAllVisible(event.target.checked)} />Selecionar todas</label><button type="button" disabled={!selectedConversationIds.length || deleteMany.isPending} onClick={deleteSelected}><Trash2 size={15}/>{deleteMany.isPending ? "Apagando…" : `Apagar selecionadas${selectedConversationIds.length ? ` (${selectedConversationIds.length})` : ""}`}</button></div>}
        {conversations.error && <div className="inbox-error">Não foi possível carregar esta fila. <button onClick={() => void conversations.refetch()}>Tentar novamente</button></div>}
        <div className="inbox-list">
          {filtered.map((row: any) => <div key={row.id} className="inbox-conversation-row">{me?.role === "admin" && <input aria-label={`Selecionar conversa de ${row.contactName || row.displayName || row.phone}`} type="checkbox" checked={selectedConversationIds.includes(row.id)} onChange={event => setSelectedConversationIds(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))}/>}<button className={`inbox-conversation ${active?.id === row.id ? "active" : ""} ${row.slaState === "overdue" ? "overdue" : ""}`} onClick={() => select(row)}>
            <ConversationAvatar url={row.profilePictureUrl} label={row.displayName || row.phone}/>
            <span className="inbox-conversation-copy">
              <strong title={row.contactName || row.displayName || row.phone}>{row.contactName || row.displayName || row.phone}</strong>
              <small title={row.lastMessageText || "Sem conteúdo"}>{row.lastMessageText || "Sem conteúdo"}</small>
              <em>{row.departmentName || "Geral"}{row.contactCity ? ` · ${row.contactCity}/${row.contactState}` : ""}</em>
              <ConversationTagChips tags={safeArray(row.tags)} limit={2}/>
            </span>
            <span className="inbox-meta"><time>{formatTime(row.lastMessageAt)}</time>{row.unreadCount > 0 && <b>{row.unreadCount}</b>}<i className={`priority ${row.priority}`}/></span>
          </button></div>)}
          {!conversations.isLoading && !conversations.error && !filtered.length && <EmptyInbox/>}
        </div>
      </> : <TeamDirectoryPanel
        departments={safeArray(teamDirectory.data)}
        loading={teamDirectory.isLoading}
        error={teamDirectory.error?.message}
        onRetry={() => void teamDirectory.refetch()}
        onSelect={(instanceName, phone) => { setTeamInstance(instanceName); setScope("team"); setSelected(null); setSearch(phone || ""); }}
      />}
    </aside>}
    <main className={`conversation-stage ${scope === "contacts" ? "contacts-main-stage" : ""}`}>{scope === "contacts" ? <WhatsAppContactPanel data={displayedWhatsAppContacts} loading={!displayedWhatsAppContacts && whatsappContacts.isLoading} error={!displayedWhatsAppContacts ? whatsappContacts.error?.message : undefined} onRetry={() => void whatsappContacts.refetch()} onOpenContact={onOpenContact} /> : scope === "team" && !teamInstance ? <TeamDirectoryStage/> : active ? <>
      <header className="conversation-stage-header">
        <div className="conversation-identity"><ConversationAvatar url={active.profilePictureUrl} label={active.displayName || active.phone}/><div><strong>{active.contactName || active.displayName || active.phone}</strong><small>{active.phone} · {active.departmentName || "Geral"}</small></div></div>
        <div className="conversation-stage-actions">
          <button aria-label="Assumir atendimento humano" title="Assumir atendimento humano" disabled={setAutomationState.isPending || active.automationState === "human_active"} onClick={() => setAutomationState.mutate({ id: active.id, state: "human_active" })}><UserRoundCheck size={18}/><span>Assumir</span></button>
          {active.automationState === "ai_active"
            ? <button aria-label="Pausar automação" title="Pausar automação" disabled={setAutomationState.isPending} onClick={() => setAutomationState.mutate({ id: active.id, state: "automation_paused" })}><Bot size={18}/><span>Pausar IA</span></button>
            : <button aria-label="Devolver atendimento à IA" title="Devolver atendimento à IA" disabled={setAutomationState.isPending || active.conversationType !== "individual" || active.status === "closed"} onClick={() => setAutomationState.mutate({ id: active.id, state: "ai_active" })}><Bot size={18}/><span>Devolver à IA</span></button>}
          <button title="Criar card" onClick={() => setCreatingCard(true)}><BriefcaseBusiness size={19}/></button>
          <button title="Enviar pesquisa NPS" aria-label="Enviar pesquisa NPS" disabled={triggerNps.isPending || active.conversationType !== "individual"} onClick={() => triggerNps.mutate({ id: active.id, requestId: crypto.randomUUID() })}><Star size={18}/><span>NPS</span></button>
          <button title={status === "waiting" ? "Retomar" : "Colocar em espera"} onClick={() => setConversationStatus.mutate({ id: active.id, status: status === "waiting" ? "open" : "waiting" })}><Clock3 size={19}/></button>
          <button title={status === "closed" ? "Reabrir" : "Finalizar"} onClick={() => setConversationStatus.mutate({ id: active.id, status: status === "closed" ? "open" : "closed" })}><Check size={20}/></button>
          <button title="Transferir" onClick={() => setTransferOpen(value => !value)}><UserRoundCheck size={19}/></button>
          <button title="Agendar retorno" onClick={() => { setCallbackOpen(value => !value); if (!callbackDueAt) { const date = new Date(Date.now() + 60 * 60_000); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); setCallbackDueAt(date.toISOString().slice(0,16)); } }}><CalendarClock size={19}/></button>
          <select aria-label="Prioridade" value={active.priority || "normal"} onChange={event => setPriority.mutate({ id: active.id, priority: event.target.value as any })}><option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option></select>
        </div>
      </header>
      <div className="conversation-context-bar">
        <span className={`conversation-status ${status}`}>{status === "open" ? "Entrada" : status === "waiting" ? "Esperando" : "Finalizada"}</span>
        <span className={`automation-state-pill ${active.automationState || "automation_paused"}`}>{({ ai_active: "IA ativa", human_active: "Atendimento humano", waiting_followup: "Aguardando retorno", automation_paused: "IA pausada", blocked: "Automação bloqueada", finished: "Atendimento finalizado" } as Record<string,string>)[active.automationState || "automation_paused"]}</span>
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
      {callbackOpen && <div className="conversation-callback-panel"><strong>Agendar retorno</strong><input aria-label="Motivo do retorno" value={callbackTitle} onChange={event => setCallbackTitle(event.target.value)} maxLength={200}/><input aria-label="Data e hora do retorno" type="datetime-local" value={callbackDueAt} onChange={event => setCallbackDueAt(event.target.value)}/><button disabled={!callbackTitle.trim() || !callbackDueAt || scheduleCallback.isPending} onClick={() => scheduleCallback.mutate({ id: active.id, title: callbackTitle.trim(), dueAt: new Date(callbackDueAt).toISOString() })}>Salvar retorno</button></div>}
      {safeArray(callbacks.data).length > 0 && <div className="conversation-callback-list"><strong>Retornos agendados</strong>{safeArray(callbacks.data).map((item:any) => <div key={item.id} className={item.status === "pending" && new Date(item.dueAt) < new Date() ? "overdue" : ""}><span>{item.title} · {item.dueAt ? new Date(item.dueAt).toLocaleString("pt-BR") : "Sem data"}</span>{item.status === "pending" ? <button disabled={completeCallback.isPending} onClick={() => completeCallback.mutate({ id: active.id, taskId: item.id })}>Concluído</button> : <small>Concluído</small>}</div>)}</div>}
      <div className="conversation-content-tabs"><button className={detailTab === "messages" ? "active" : ""} onClick={() => setDetailTab("messages")}><MessageCircle size={17}/>Mensagens</button><button className={detailTab === "notes" ? "active" : ""} onClick={() => setDetailTab("notes")}><StickyNote size={17}/>Notas <b>{safeArray(notes.data).length}</b></button></div>
      {detailTab === "messages" ? <MessageTimeline conversationId={active.id} rows={safeArray(messages.data)}/> : <NotesPanel rows={safeArray(notes.data)} onAdd={body => addNote.mutate({ conversationId: active.id, body, authorName: me?.name || me?.email || undefined })}/>}
      {detailTab === "messages" && <div className="conversation-composer">
        <div className="composer-suggestion"><button disabled={suggest.isPending || active.aiMode === "manual"} onClick={() => suggest.mutate({ conversationId: active.id })}><Sparkles size={15}/>{suggest.isPending ? "Analisando conversa..." : "Sugerir resposta"}</button></div>
        <textarea value={message} onChange={event => setMessage(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder="Digite sua mensagem ou arraste um arquivo..."/>
        {send.error && <div className="composer-error">Mensagem não enviada: {send.error.message}</div>}
        <div className="composer-tools"><div><button title="Anexar"><Paperclip size={19}/></button><button title="Resposta rápida"><MessageSquareText size={19}/></button><button title="Emoji"><Smile size={19}/></button><button type="button" className={`composer-ai-toggle ${active.aiMode === "manual" ? "manual" : "assist"}`} aria-pressed={active.automationState === "ai_active"} disabled={setAutomationState.isPending || active.automationState === "blocked"} title={active.automationState === "blocked" ? "Automação bloqueada por segurança" : active.aiMode === "manual" ? "Clique para ativar o atendimento automático" : "Clique para pausar o atendimento automático"} onClick={() => setAutomationState.mutate({ id: active.id, state: active.aiMode === "manual" ? "ai_active" : "automation_paused" })}><Bot size={16}/>{active.aiMode === "manual" ? "Manual · ativar IA" : "IA ativa · pausar"}</button></div><button className="composer-send" disabled={!message.trim() || send.isPending} onClick={sendMessage}><Send size={19}/></button></div>
      </div>}
      {creatingCard && <CreateCardDialog conversation={active} onClose={() => setCreatingCard(false)}/>} 
    </> : scope === "team" && teamInstance ? <TeamInstanceEmpty instanceName={teamInstance}/> : <EmptyStage/>}</main>
  </section>;
}

function WhatsAppContactPanel({ data, loading, error, onRetry, onOpenContact }: { data:any; loading:boolean; error?:string; onRetry:()=>void; onOpenContact?: (phone:string)=>void }) {
  return <div className="team-directory contact-directory"><header><strong>Contatos do WhatsApp</strong><small>Agenda sincronizada. Abra um contato para ver a conversa.</small></header>{loading && <p className="team-directory-state">Carregando contatos…</p>}{error && <p className="team-directory-state" role="alert">Não foi possível carregar os contatos. {error} <button type="button" onClick={onRetry}>Tentar novamente</button></p>}{!loading && !error && !data?.configured && <p className="team-directory-state">Este perfil ainda não possui uma instância WhatsApp configurada.</p>}{!loading && !error && data?.configured && <div className="contact-table-wrap"><table className="contact-table"><thead><tr><th>Contato</th><th>Telefone</th><th>Produtos mais comprados</th><th>Conversas</th><th>Oportunidades</th><th>Faturamento</th><th>Próxima compra</th></tr></thead><tbody>{data.contacts.map((contact:any)=><tr key={contact.id} onClick={()=>onOpenContact?.(contact.phone)}><td><span className="contact-table-name"><span className="inbox-avatar">{initials(contact.name)}</span><strong>{contact.name}</strong></span></td><td>{contact.phone}</td><td>{contact.indicators?.topProducts || "Sem histórico"}</td><td>{contact.indicators?.conversations ?? 0}</td><td>{contact.indicators?.opportunities ?? 0}</td><td>{Number(contact.indicators?.revenue || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}</td><td>{contact.indicators?.followUpAlert ? "Follow-up recomendado" : contact.indicators?.averagePurchaseInterval ? `Em média ${contact.indicators.averagePurchaseInterval} dias` : "Sem previsão"}</td></tr>)}</tbody></table>{!data.contacts.length && <p className="team-directory-state">Nenhum contato retornado pela instância.</p>}</div>}</div>;
}

function WhatsAppContactStage({ configured }: { configured:boolean }) {
  return <div className="empty-conversation-stage team-directory-stage"><span><CircleUserRound size={38}/></span><h2>Contatos</h2><p>{configured ? "Selecione um contato na lista para consultar conversas e indicadores comerciais." : "Conecte uma instância WhatsApp para carregar os contatos."}</p></div>;
}

function TeamDirectoryPanel({ departments, loading, error, onRetry, onSelect }: { departments:any[]; loading:boolean; error?:string; onRetry:()=>void; onSelect:(instanceName:string, phone?:string)=>void }) {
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
          {members.map((member:any) => <article key={member.id} className="team-member-card">
            <button type="button" className="team-member-open" disabled={!member.instanceName} onClick={() => member.instanceName && onSelect(member.instanceName, member.phone)}><strong>{member.name || member.email || "Membro da equipe"}</strong><span>{member.instanceName ? "Abrir conversa deste WhatsApp" : "Instância não configurada"}</span></button>
            <small>{member.role === "admin" ? "Administrador" : member.role === "supervisor" ? "Supervisor" : "Operador"}</small>
            <small>{member.instanceName ? `WhatsApp: ${member.instanceName}` : "WhatsApp ainda não configurado"}</small>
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

function TeamInstanceEmpty({ instanceName }: { instanceName: string }) {
  return <div className="empty-conversation-stage team-directory-stage"><span><UsersRound size={38}/></span><h2>Nenhuma conversa neste WhatsApp</h2><p>A instância <strong>{instanceName}</strong> está selecionada, mas ainda não há conversas registradas para ela. A conexão pode estar offline ou nenhum cliente enviou mensagem para este número.</p><small>Para abrir uma conversa com o colega, cadastre o telefone dele e inicie um atendimento pelo WhatsApp.</small></div>;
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

function MessageTimeline({ conversationId, rows }: { conversationId: string; rows: any[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [rows.length]);
  return <div className="message-timeline">{rows.map(row => <div className={`message-row ${row.direction}`} key={row.id}><article>{["image", "video", "audio", "document", "sticker"].includes(row.messageType) ? <MessageAttachment conversationId={conversationId} row={row}/> : <p>{row.reactionEmoji ? `Reação: ${row.reactionEmoji}` : row.body || "Evento sem texto"}</p>}<time>{formatTime(row.createdAt)}</time></article></div>)}<div ref={end}/></div>;
}

function MessageAttachment({ conversationId, row }: { conversationId: string; row: any }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const media = trpc.conversations.media.useQuery({ conversationId, messageId: row.id }, { enabled: visible, retry: false });
  useEffect(() => {
    if (visible || !container.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "350px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);
  const src = media.data?.src;
  return <div ref={container} className="message-attachment">
    {!src && media.error ? <button type="button" onClick={() => void media.refetch()}>Falha ao carregar midia. Tentar novamente.</button>
      : !src ? <span>{visible ? "Carregando m\u00eddia..." : "M\u00eddia"}</span>
      : row.messageType === "image" || row.messageType === "sticker" ? <img loading="lazy" src={src} alt={row.messageType === "sticker" ? "Figurinha recebida" : "Imagem recebida"}/>
      : row.messageType === "video" ? <video preload="metadata" controls src={src}/>
      : row.messageType === "audio" ? <audio preload="metadata" controls src={src}/>
      : <a href={src} target="_blank" rel="noreferrer">Abrir documento recebido</a>}
  </div>;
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
