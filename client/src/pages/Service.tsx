import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  CircleHelp,
  Contact,
  FileBarChart,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Bot,
  Send,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  Workflow,
} from "lucide-react";
import "../chat.css";
import "../service-layout.css";
import "../service-sidebar-collapse.css";
import "../composer-layout.css";
import "../radar-navigation.css";
import Pipeline from "../components/Pipeline";
import ContactList from "../components/ContactList";
import Operations from "../components/Operations";
import AIAgents from "../components/AIAgents";
import UserRoles from "../components/UserRoles";
import CreateCardDialog from "../components/CreateCardDialog";
import RadarComercial from "../components/RadarComercial";
import WorkbookSettings from "../components/WorkbookSettings";
import ServiceSettings from "../components/ServiceSettings";
import ConversationsWorkspace from "../components/ConversationsWorkspace";
import BotsStudio from "../components/BotsStudio";
import ManagementDashboard, { type DashboardTab } from "../components/ManagementDashboard";
import LifecycleAutomations from "../components/LifecycleAutomations";

type Status = "open" | "waiting" | "closed";
type Tab =
  | "dashboard"
  | "conversas"
  | "contatosConversas"
  | "funil"
  | "contatos"
  | "radar"
  | "operacoes"
  | "agentes"
  | "bots"
  | "automations"
  | "configuracoes";

const SERVICE_SIDEBAR_STORAGE_KEY = "crm-service-sidebar-collapsed";
const SERVICE_NAVIGATION_STORAGE_KEY = "crm-service-navigation:v1";
const serviceTabs = new Set<Tab>([
  "dashboard", "conversas", "contatosConversas", "funil", "contatos", "radar",
  "operacoes", "agentes", "bots", "automations", "configuracoes",
]);
const dashboardTabs = new Set<DashboardTab>(["attendance", "sales", "ranking", "nps"]);
const radarViews = new Set(["overview", "prospects", "routes", "visits"]);

function readSavedNavigation(): { tab: Tab; dashboardTab: DashboardTab; radarView: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(SERVICE_NAVIGATION_STORAGE_KEY) || "null");
    return {
      tab: serviceTabs.has(saved?.tab) ? saved.tab : "dashboard",
      dashboardTab: dashboardTabs.has(saved?.dashboardTab) ? saved.dashboardTab : "attendance",
      radarView: radarViews.has(saved?.radarView) ? saved.radarView : "overview",
    };
  } catch {
    return { tab: "dashboard", dashboardTab: "attendance", radarView: "overview" };
  }
}

function LoginScreen({ sessionError }: { sessionError?: string }) {
  const utils = trpc.useUtils();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = trpc.auth.login.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate({ email: email.trim().toLowerCase(), password });
  };

  return (
    <main className="service-auth-screen">
      <section
        className="service-auth-card"
        aria-labelledby="service-auth-title"
      >
        <img
          className="service-auth-logo"
          src="/branding/logo-padrao.png"
          alt="Grupo ABR"
        />
        <span className="service-auth-kicker">ACESSO SEGURO</span>
        <h1 id="service-auth-title">Entre na sua conta</h1>
        <p className="service-auth-description">
          Use suas credenciais para acessar o CRM Grupo ABR.
        </p>
        {sessionError && (
          <p className="service-auth-error" role="alert">
            {sessionError}
          </p>
        )}
        <form className="service-auth-form" onSubmit={submit}>
          <label htmlFor="service-login-email">E-mail</label>
          <input
            id="service-login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={event => setEmail(event.target.value)}
            required
          />
          <label htmlFor="service-login-password">Senha</label>
          <input
            id="service-login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={event => setPassword(event.target.value)}
            required
          />
          {login.error && (
            <p className="service-auth-error" role="alert">
              {login.error.data?.code === "UNAUTHORIZED"
                ? "E-mail ou senha inválidos."
                : "Não foi possível entrar. Verifique a conexão e tente novamente."}
            </p>
          )}
          <button type="submit" disabled={login.isPending}>
            {login.isPending ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function Service() {
  const { user, loading, error: authError, logout } = useAuth();
  const [savedNavigation] = useState(readSavedNavigation);
  const [tab, setTab] = useState<Tab>(savedNavigation.tab);
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>(savedNavigation.dashboardTab);
  const [dashboardExpanded, setDashboardExpanded] = useState(savedNavigation.tab === "dashboard");
  const [conversationPhone, setConversationPhone] = useState<string | undefined>();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem(SERVICE_SIDEBAR_STORAGE_KEY) === "true",
  );
  const title = {
    dashboard: "Dashboard gerencial",
    conversas: "Conversas",
    contatosConversas: "Contatos",
    funil: "Funil comercial",
    contatos: "Clientes",
    radar: "Radar Comercial",
    operacoes: "Operação",
    agentes: "Agentes de IA",
    bots: "Bots",
    automations: "Automações",
    configuracoes: "Configurações",
  }[tab];
  const isAdmin = user?.role === "admin";
  const radarFrame = useRef<HTMLIFrameElement>(null);
  const [radarReady, setRadarReady] = useState(false);
  const [radarExpanded, setRadarExpanded] = useState(savedNavigation.tab === "radar");
  const [conversationsExpanded, setConversationsExpanded] = useState(false);
  useEffect(() => {
    setConversationsExpanded(tab === "conversas" || tab === "contatosConversas");
    setDashboardExpanded(tab === "dashboard");
    setRadarExpanded(tab === "radar");
  }, [tab]);
  const [radarView, setRadarView] = useState(savedNavigation.radarView);
  useEffect(() => {
    try {
      localStorage.setItem(SERVICE_NAVIGATION_STORAGE_KEY, JSON.stringify({ tab, dashboardTab, radarView }));
    } catch { /* navigation still works if storage is unavailable */ }
  }, [tab, dashboardTab, radarView]);
  useEffect(() => {
    const syncView = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== radarFrame.current?.contentWindow
      )
        return;
      if (
        event.data?.type === "crm-radar-view" &&
        ["overview", "prospects", "routes", "visits"].includes(event.data.view)
      ) {
        setRadarView(event.data.view);
      }
    };
    window.addEventListener("message", syncView);
    return () => window.removeEventListener("message", syncView);
  }, []);
  useEffect(() => {
    localStorage.setItem(SERVICE_SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    if (sidebarCollapsed) setRadarExpanded(false);
  }, [sidebarCollapsed]);
  const handleLogout = async () => {
    setLogoutError(null);
    try {
      await logout();
    } catch {
      setLogoutError("Não foi possível encerrar a sessão. Tente novamente.");
    }
  };
  const go = (value: Tab) => {
    if (value === tab) {
      if (value === "radar") setRadarExpanded(expanded => !expanded);
      if (value === "dashboard") setDashboardExpanded(expanded => !expanded);
      return;
    }
    setRadarExpanded(value === "radar");
    setDashboardExpanded(value === "dashboard");
    setRadarReady(false);
    setTab(value);
  };
  if (loading) {
    return (
      <main className="service-auth-screen" aria-live="polite">
        <p className="service-auth-loading">
          {user ? "Encerrando sua sessão..." : "Verificando sua sessão..."}
        </p>
      </main>
    );
  }
  if (!user) {
    return (
      <LoginScreen
        sessionError={
          authError
            ? "Não foi possível confirmar sua sessão. Verifique a conexão e tente novamente."
            : undefined
        }
      />
    );
  }
  const heartbeat = <PresenceHeartbeat />;
  const radarItems = [
    {
      view: "overview",
      label: "Visão geral",
      selector: '[data-view="overview"]',
    },
    {
      view: "prospects",
      label: "Prospects",
      selector: '[data-view="prospects"]',
    },
    {
      view: "routes",
      label: "Planejar rota",
      selector: '[data-view="routes"]',
    },
    { view: "visits", label: "Visitas", selector: '[data-view="visits"]' },
    { label: "Territórios", selector: '[data-action="open-territory"]' },
    { label: "Critérios e pesos", selector: '[data-action="open-settings"]' },
    {
      label: "Segmentos e CNAEs",
      selector: '[data-feature-action="open-segments"]',
    },
  ];
  const handleRadarLoad = () => {
    setRadarReady(true);
    if (radarView === "overview") return;
    const item = radarItems.find(candidate => candidate.view === radarView);
    if (!item) return;
    window.requestAnimationFrame(() => {
      radarFrame.current?.contentDocument
        ?.querySelector<HTMLButtonElement>(item.selector)
        ?.click();
    });
  };
  return (
    <div className={`service-shell${sidebarCollapsed ? " service-shell-collapsed" : ""}`}>
      {heartbeat}
      <aside className="service-sidebar">
        <div className="service-brand">
          <img src="/branding/logo-laranja.png" alt="Grupo ABR" />
          <div className="service-brand-copy">
            <strong>Grupo ABR</strong>
            <small>Central de atendimento</small>
          </div>
          <button
            type="button"
            className="service-sidebar-toggle"
            onClick={() => setSidebarCollapsed(collapsed => !collapsed)}
            aria-label={sidebarCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            aria-expanded={!sidebarCollapsed}
            aria-controls="service-primary-navigation"
            title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        <nav id="service-primary-navigation" aria-label="Navegação principal">
          <button
            className={tab === "dashboard" ? "active" : ""}
            aria-label="Dashboard gerencial"
            title="Dashboard gerencial"
            onClick={() => go("dashboard")}
            aria-expanded={dashboardExpanded}
            aria-controls="crm-dashboard-nav"
          >
            <LayoutDashboard size={17} />
            <span className="service-nav-label">Dashboard</span>
          </button>
          <div id="crm-dashboard-nav" className="crm-radar-nav" hidden={!dashboardExpanded} aria-label="Seções do dashboard">
            {([
              ["attendance", "Atendimento"],
              ["sales", "Vendas"],
              ["ranking", "Ranking comercial"],
              ["nps", "Outros dados"],
            ] as const).map(([key, label]) => <button key={key} type="button" aria-current={tab === "dashboard" && dashboardTab === key ? "page" : undefined} onClick={() => { setDashboardTab(key); if (tab !== "dashboard") go("dashboard"); }}>{label}</button>)}
          </div>
          <button
            className={tab === "conversas" ? "active" : ""}
            aria-label="Conversas"
            title="Conversas"
            onClick={() => go("conversas")}
            aria-expanded={conversationsExpanded}
            aria-controls="crm-conversations-nav"
          >
            <Inbox size={17} />
            <span className="service-nav-label">Conversas</span>
          </button>
          <div id="crm-conversations-nav" className="crm-radar-nav" hidden={!conversationsExpanded} aria-label="Opções de Conversas">
            <button type="button" aria-current={tab === "conversas" ? "page" : undefined} onClick={() => go("conversas")}>Minha fila</button>
            <button type="button" aria-current={tab === "contatosConversas" ? "page" : undefined} onClick={() => go("contatosConversas")}>Contatos</button>
          </div>
          <button
            className={tab === "funil" ? "active" : ""}
            aria-label="Funil comercial"
            title="Funil comercial"
            onClick={() => go("funil")}
          >
            <Contact size={17} />
            <span className="service-nav-label">Funil comercial</span>
          </button>
          <button
            className={tab === "radar" ? "active" : ""}
            aria-label="Radar Comercial"
            title="Radar Comercial"
            onClick={() => go("radar")}
            aria-expanded={radarExpanded}
            aria-controls="crm-radar-nav"
          >
            <Contact size={17} />
            <span className="service-nav-label">Radar Comercial</span>
            <span className="crm-radar-chevron service-nav-label" aria-hidden="true">
              ⌄
            </span>
          </button>
          <div
            id="crm-radar-nav"
            className="crm-radar-nav"
            hidden={!radarExpanded}
            aria-label="Opções do Radar Comercial"
          >
            {radarItems.map(item => (
              <button
                key={item.selector}
                type="button"
                aria-current={item.view === radarView ? "page" : undefined}
                disabled={!radarReady}
                onClick={() =>
                  radarFrame.current?.contentDocument
                    ?.querySelector<HTMLButtonElement>(item.selector)
                    ?.click()
                }
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            className={tab === "bots" ? "active" : ""}
            aria-label="Bots"
            title="Bots"
            onClick={() => go("bots")}
          >
            <Bot size={17} />
            <span className="service-nav-label">Bots</span>
          </button>
          <button
            className={tab === "automations" ? "active" : ""}
            aria-label="Automações"
            title="Automações"
            onClick={() => go("automations")}
          >
            <Workflow size={17} />
            <span className="service-nav-label">Automações</span>
          </button>
          <button
            className={tab === "agentes" ? "active" : ""}
            aria-label="Agentes de IA"
            title="Agentes de IA"
            onClick={() => go("agentes")}
          >
            <Sparkles size={17} />
            <span className="service-nav-label">Agentes de IA</span>
          </button>
          <div className="service-divider" />
          <button
            className={tab === "contatos" ? "active" : ""}
            aria-label="Clientes"
            title="Clientes"
            onClick={() => go("contatos")}
          >
            <Contact size={17} />
            <span className="service-nav-label">Clientes</span>
          </button>
          <button
            className={tab === "operacoes" ? "active" : ""}
            aria-label="Operação"
            title="Operação"
            onClick={() => go("operacoes")}
          >
            <FileBarChart size={17} />
            <span className="service-nav-label">Operação</span>
          </button>
          <button
            className={tab === "configuracoes" ? "active" : ""}
            aria-label="Configurações"
            title="Configurações"
            onClick={() => go("configuracoes")}
          >
            <Settings size={17} />
            <span className="service-nav-label">Configurações</span>
          </button>
        </nav>
        <div className="service-help" title="Central de operação">
          <CircleHelp size={15} /> <span>Central de operação</span>
        </div>
      </aside>
      <main className={`service-main ${tab === "dashboard" ? "service-main-dashboard" : ""}`}>
        <header className="service-topbar">
          <div>
            <span className="service-kicker">GRUPO ABR / ATENDIMENTO</span>
            <h1>{title}</h1>
          </div>
          <div className="service-topbar-account-area">
            <span className="service-status">
              <i /> Serviço ativo
            </span>
            <PresenceControl />
            <div className="service-profile">
              <span className="service-profile-avatar" aria-hidden="true">
                {(user.name?.trim() || user.email || "U")
                  .split(/\s+/)
                  .slice(0, 2)
                  .map(part => part[0])
                  .join("")
                  .toUpperCase()}
              </span>
              <div className="service-profile-copy">
                <strong>{user.name?.trim() || user.email || "Usuário"}</strong>
                <span>{user.email}</span>
                <small>
                  Perfil ativo ·{" "}
                  {user.role === "admin"
                    ? "Administrador"
                    : user.role === "supervisor"
                      ? "Supervisor"
                      : "Operador"}
                </small>
              </div>
            </div>
            <button
              type="button"
              className="service-logout-button"
              onClick={() => void handleLogout()}
              aria-label="Sair da conta"
            >
              <LogOut size={15} />
              Sair
            </button>
            {logoutError && (
              <span className="service-logout-error" role="alert">
                {logoutError}
              </span>
            )}
          </div>
        </header>

        {tab === "dashboard" && <ManagementDashboard key="dashboard" tab={dashboardTab} onOpenConversation={phone => { setConversationPhone(phone); setTab("conversas"); }} />}
        {(tab === "conversas" || tab === "contatosConversas") && <ConversationsWorkspace initialScope={tab === "contatosConversas" ? "contacts" : "mine"} initialPhone={conversationPhone} onOpenContact={phone => { setConversationPhone(phone); setTab("conversas"); }} />}
        {tab === "funil" && <Pipeline key="funil" />}
        {tab === "contatos" && <ContactList key="clientes" />}
        {tab === "radar" && (
          <RadarComercial
            key="radar"
            frameRef={radarFrame}
            onLoad={handleRadarLoad}
          />
        )}
        {tab === "operacoes" && <Operations key="operacoes" />}
        {tab === "agentes" && <AIAgents key="agentes" />}
        {tab === "bots" && <BotsStudio key="bots" />}
        {tab === "automations" && <LifecycleAutomations key="automations" />}
        {tab === "configuracoes" && <ServiceSettings key="configuracoes" />}
      </main>
    </div>
  );
}

function PresenceControl() {
  const presence = trpc.auth.availability.useQuery(undefined, { staleTime: 30_000 });
  const update = trpc.auth.setAvailability.useMutation({ onSuccess: () => void presence.refetch(), onError: error => window.alert(`Nao foi possivel atualizar disponibilidade: ${error.message}`) });
  return <label className="service-availability"><span>Atendimento</span><select aria-label="Disponibilidade para receber atendimentos" value={presence.data?.status || "available"} disabled={presence.isLoading || update.isPending} onChange={event => update.mutate({ status: event.target.value as "available" | "unavailable" })}><option value="available">Disponivel</option><option value="unavailable">Indisponivel</option></select></label>;
}

function PresenceHeartbeat() {
  const heartbeat = trpc.auth.heartbeat.useMutation();
  useEffect(() => {
    heartbeat.mutate();
    const timer = window.setInterval(() => heartbeat.mutate(), 45_000);
    return () => window.clearInterval(timer);
  }, []);
  return null;
}

function Conversations() {
  const [status, setStatus] = useState<Status>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState("");
  const query = trpc.conversations.list.useQuery(
    { status },
    { refetchInterval: 4000 }
  );
  const list: any[] = query.data ?? [];
  const active = list.find((x: any) => x.id === selected) ?? list[0];
  const messages = trpc.conversations.messages.useQuery(
    { conversationId: active?.id ?? "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(active?.id), refetchInterval: 4000 }
  );
  const send = trpc.evolution.sendText.useMutation({
    onSuccess: () => {
      void query.refetch();
      void messages.refetch();
    },
  });
  const statusMutation = trpc.conversations.setStatus.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const transfer = trpc.conversations.transfer.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const departments = trpc.conversations.departments.useQuery(undefined, {
    refetchInterval: 30000,
  });
  const [assignee, setAssignee] = useState("");
  const [creatingCard, setCreatingCard] = useState(false);
  const markRead = trpc.conversations.markRead.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const remove = trpc.conversations.delete.useMutation({
    onSuccess: () => {
      setSelected(null);
      void query.refetch();
    },
  });
  const sendMessage = () => {
    if (active && text.trim()) {
      send.mutate({ conversationId: active.id, text: text.trim() });
      setText("");
    }
  };
  const act = (value: Status) =>
    active && statusMutation.mutate({ id: active.id, status: value });
  return (
    <section className="service-content conversation-layout">
      <div className="conversation-list">
        <div className="service-panel-heading">
          <div>
            <span className="service-kicker">CAIXA DE ENTRADA</span>
            <h2>Conversas</h2>
          </div>
          <button
            className="service-secondary"
            onClick={() => void query.refetch()}
          >
            Atualizar
          </button>
        </div>
        <div className="conversation-filters">
          {(
            [
              ["open", "Entrada"],
              ["waiting", "Esperando"],
              ["closed", "Finalizados"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className={status === value ? "selected" : ""}
              onClick={() => {
                setStatus(value);
                setSelected(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="conversation-search">
          <MessageCircle size={15} />
          <input placeholder="Buscar conversa" />
        </div>
        <div className="conversation-items">
          {list.map(item => (
            <button
              key={item.id}
              className={`conversation-item ${active?.id === item.id ? "selected" : ""}`}
              onClick={() => {
                setSelected(item.id);
                markRead.mutate({ id: item.id });
              }}
            >
              {item.profilePictureUrl ? (
                <img
                  className="conversation-avatar-image"
                  src={item.profilePictureUrl}
                  alt=""
                />
              ) : (
                <span className="conversation-avatar">
                  <MessageCircle size={16} />
                </span>
              )}
              <span>
                <strong>
                  {item.conversationType === "group"
                    ? `👥 ${item.displayName || "Grupo"}`
                    : item.displayName || item.phone}
                </strong>
                {item.unreadCount > 0 && (
                  <b className="unread-badge">{item.unreadCount}</b>
                )}
                <small>
                  {item.conversationType === "group" &&
                  item.lastParticipantPhone
                    ? `De ${item.lastParticipantPhone}: `
                    : ""}
                  {item.lastMessageText || "Sem texto"}
                </small>
              </span>
            </button>
          ))}
          {!query.isLoading && !list.length && (
            <p className="service-muted">Nenhuma conversa neste estado.</p>
          )}
        </div>
      </div>
      <div className="conversation-detail">
        {active ? (
          <div className="chat-panel">
            <div className="chat-heading">
              {active.profilePictureUrl ? (
                <img
                  className="chat-profile-image"
                  src={active.profilePictureUrl}
                  alt=""
                />
              ) : (
                <span className="conversation-avatar">
                  <MessageCircle size={18} />
                </span>
              )}
              <div>
                <span className="service-kicker">ATENDIMENTO</span>
                <h2>
                  {active.conversationType === "group"
                    ? `👥 ${active.displayName || "Grupo"}`
                    : active.displayName || active.phone}
                </h2>
                <small>{active.phone}</small>
              </div>
              <span className="chat-state">
                {status === "open"
                  ? "Entrada"
                  : status === "waiting"
                    ? "Esperando"
                    : "Finalizado"}
              </span>
              <div className="chat-actions">
                <button
                  className="service-primary"
                  onClick={() => setCreatingCard(true)}
                >
                  Criar card
                </button>
                <button
                  className="service-secondary"
                  onClick={() => act(status === "closed" ? "open" : "closed")}
                >
                  {status === "closed" ? "Reabrir" : "Finalizar"}
                </button>
                <button
                  className="service-secondary"
                  onClick={() => act("waiting")}
                >
                  Esperar
                </button>
                <select
                  className="service-secondary transfer-select"
                  value={assignee}
                  onChange={e => {
                    setAssignee(e.target.value);
                    const member = (departments.data || [])
                      .flatMap((d: any) => d.members || [])
                      .find((m: any) => String(m.id) === e.target.value);
                    setAssignee(e.target.value);
                  }}
                >
                  <option value="">Transferir para...</option>
                  {(departments.data || []).map((d: any) => (
                    <optgroup key={d.id} label={d.name}>
                      {(d.members || []).map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  className="service-primary transfer-confirm"
                  disabled={!assignee}
                  onClick={() => {
                    const member = (departments.data || [])
                      .flatMap((d: any) => d.members || [])
                      .find((m: any) => String(m.id) === assignee);
                    if (member)
                      transfer.mutate({
                        id: active.id,
                        assignedTo: member.email,
                        reason: "Transferência manual",
                      });
                  }}
                >
                  Confirmar transferência
                </button>
                <button
                  className="service-secondary delete-conversation"
                  onClick={() =>
                    window.confirm("Excluir esta conversa e seu histórico?") &&
                    remove.mutate({ id: active.id })
                  }
                >
                  🗑
                </button>
              </div>
            </div>
            {creatingCard && (
              <CreateCardDialog
                conversation={active}
                onClose={() => setCreatingCard(false)}
              />
            )}
            <div className="chat-messages">
              {messages.data?.map((m: any) => (
                <div
                  className={`chat-bubble ${m.direction === "outbound" ? "outbound" : "inbound"}`}
                  key={m.id}
                >
                  {m.messageType === "image" && m.mediaUrl ? (
                    <img src={m.mediaUrl} alt="Imagem recebida" />
                  ) : m.messageType === "video" && m.mediaUrl ? (
                    <video src={m.mediaUrl} controls />
                  ) : m.messageType === "audio" && m.mediaUrl ? (
                    <audio src={m.mediaUrl} controls />
                  ) : (
                    <p>
                      {m.reactionEmoji
                        ? `Reação: ${m.reactionEmoji}`
                        : m.body || "Evento sem texto"}
                    </p>
                  )}
                  <small>{m.messageType !== "text" ? m.messageType : ""}</small>
                  <time>
                    {new Date(m.createdAt).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
              ))}
            </div>
            <div className="chat-composer">
              <input
                value={text}
                onChange={e => setText(e.target.value)}
                onKeyDown={e => e.key === "Enter" && sendMessage()}
                placeholder="Digite uma resposta"
              />
              <button
                className="service-primary"
                onClick={sendMessage}
                disabled={send.isPending}
              >
                Enviar
              </button>
            </div>
          </div>
        ) : (
          <Empty
            title="Nenhuma conversa neste estado"
            text="Mensagens recebidas pelo WhatsApp aparecerão aqui."
          />
        )}
      </div>
    </section>
  );
}

function slaLabel(item: any) {
  if (item.status === "closed") return "Encerrado";
  const due = item.firstRespondedAt
    ? item.resolutionDueAt
    : item.firstResponseDueAt;
  if (!due) return "SLA não calculado";
  const minutes = Math.ceil((new Date(due).getTime() - Date.now()) / 60000);
  if (minutes < 0) return `SLA vencido há ${Math.abs(minutes)} min`;
  if (minutes < 60) return `${minutes} min para o SLA`;
  return `${Math.ceil(minutes / 60)} h para o SLA`;
}

function ConversationsV2() {
  const [status, setStatus] = useState<Status>("open"),
    [selected, setSelected] = useState<string | null>(null),
    [text, setText] = useState(""),
    [search, setSearch] = useState(""),
    [assignee, setAssignee] = useState(""),
    [transferReason, setTransferReason] = useState(""),
    [creatingCard, setCreatingCard] = useState(false);
  const me = trpc.auth.me.useQuery().data;
  const query = trpc.conversations.list.useQuery(
    { status },
    { refetchInterval: 4000 }
  );
  const source = query.data ?? [];
  const list = source.filter((item: any) =>
    `${item.displayName} ${item.phone} ${item.lastMessageText}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );
  const active = source.find((item: any) => item.id === selected) ?? list[0];
  const messages = trpc.conversations.messages.useQuery(
    { conversationId: active?.id ?? "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(active?.id), refetchInterval: 4000 }
  );
  const refresh = () => {
    void query.refetch();
    void messages.refetch();
  };
  const send = trpc.evolution.sendText.useMutation({ onSuccess: refresh });
  const statusMutation = trpc.conversations.setStatus.useMutation({
    onSuccess: refresh,
  });
  const priorityMutation = trpc.conversations.setPriority.useMutation({
    onSuccess: refresh,
  });
  const transfer = trpc.conversations.transfer.useMutation({
    onSuccess: () => {
      setAssignee("");
      setTransferReason("");
      refresh();
    },
  });
  const departments = trpc.conversations.departments.useQuery(undefined, {
    refetchInterval: 30000,
  });
  const markRead = trpc.conversations.markRead.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const sendMessage = () => {
    if (active && text.trim() && !send.isPending) {
      send.mutate({
        conversationId: active.id,
        text: text.trim(),
      });
      setText("");
    }
  };
  const act = (value: Status) =>
    active && statusMutation.mutate({ id: active.id, status: value });
  const members = (departments.data || []).flatMap((department: any) =>
    (department.members || []).map((member: any) => ({
      ...member,
      department: department.name,
    }))
  );
  const mutationError =
    send.error ||
    statusMutation.error ||
    priorityMutation.error ||
    transfer.error;
  return (
    <section className="service-content conversation-layout">
      <div className="conversation-list">
        <div className="service-panel-heading">
          <div>
            <span className="service-kicker">CAIXA DE ENTRADA</span>
            <h2>Conversas</h2>
          </div>
          <button
            className="service-secondary"
            onClick={() => void query.refetch()}
          >
            Atualizar
          </button>
        </div>
        <div className="conversation-filters">
          {(
            [
              ["open", "Entrada"],
              ["waiting", "Esperando"],
              ["closed", "Finalizados"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className={status === value ? "selected" : ""}
              onClick={() => {
                setStatus(value);
                setSelected(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="conversation-search">
          <MessageCircle size={15} />
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Buscar conversa"
          />
        </div>
        <div className="conversation-items">
          {list.map((item: any) => (
            <button
              key={item.id}
              className={`conversation-item ${active?.id === item.id ? "selected" : ""} priority-${item.priority} sla-${item.slaState}`}
              onClick={() => {
                setSelected(item.id);
                markRead.mutate({ id: item.id });
              }}
            >
              {item.profilePictureUrl ? (
                <img
                  className="conversation-avatar-image"
                  src={item.profilePictureUrl}
                  alt=""
                />
              ) : (
                <span className="conversation-avatar">
                  <MessageCircle size={16} />
                </span>
              )}
              <span>
                <strong>
                  {item.conversationType === "group"
                    ? `👥 ${item.displayName || "Grupo"}`
                    : item.displayName || item.phone}
                </strong>
                {item.unreadCount > 0 && (
                  <b className="unread-badge">{item.unreadCount}</b>
                )}
                <small>{item.lastMessageText || "Sem texto"}</small>
                <em>
                  {item.priority === "urgent"
                    ? "Urgente"
                    : item.priority === "high"
                      ? "Alta"
                      : item.priority === "low"
                        ? "Baixa"
                        : "Normal"}{" "}
                  · {slaLabel(item)}
                </em>
              </span>
            </button>
          ))}
          {!query.isLoading && !list.length && (
            <p className="service-muted">Nenhuma conversa neste estado.</p>
          )}
        </div>
      </div>
      <div className="conversation-detail">
        {active ? (
          <div className="chat-panel">
            <div className="chat-heading">
              {active.profilePictureUrl ? (
                <img
                  className="chat-profile-image"
                  src={active.profilePictureUrl}
                  alt=""
                />
              ) : (
                <span className="conversation-avatar">
                  <MessageCircle size={18} />
                </span>
              )}
              <div>
                <span className="service-kicker">ATENDIMENTO</span>
                <h2>{active.displayName || active.phone}</h2>
                <small>
                  {active.assignedTo
                    ? `Responsável: ${active.assignedTo}`
                    : "Não atribuído"}{" "}
                  · {slaLabel(active)}
                </small>
              </div>
              <span className={`chat-state sla-${active.slaState}`}>
                {status === "open"
                  ? "Entrada"
                  : status === "waiting"
                    ? "Esperando"
                    : "Finalizado"}
              </span>
              <div className="chat-actions">
                <button
                  className="service-primary"
                  onClick={() => setCreatingCard(true)}
                >
                  Criar card
                </button>
                <button
                  className="service-secondary"
                  onClick={() => act(status === "closed" ? "open" : "closed")}
                >
                  {status === "closed" ? "Reabrir" : "Finalizar"}
                </button>
                <button
                  className="service-secondary"
                  onClick={() => act("waiting")}
                >
                  Esperar
                </button>
                <select
                  className="service-secondary"
                  value={active.priority || "normal"}
                  onChange={event =>
                    priorityMutation.mutate({
                      id: active.id,
                      priority: event.target.value as any,
                    })
                  }
                >
                  <option value="low">Prioridade baixa</option>
                  <option value="normal">Prioridade normal</option>
                  <option value="high">Prioridade alta</option>
                  <option value="urgent">Urgente</option>
                </select>
              </div>
            </div>
            {creatingCard && (
              <CreateCardDialog
                conversation={active}
                onClose={() => setCreatingCard(false)}
              />
            )}
            <div className="transfer-bar">
              <select
                value={assignee}
                onChange={event => setAssignee(event.target.value)}
              >
                <option value="">Transferir para...</option>
                {members.map((member: any) => (
                  <option key={member.id} value={member.email}>
                    {member.department} · {member.name}
                  </option>
                ))}
              </select>
              <input
                value={transferReason}
                onChange={event => setTransferReason(event.target.value)}
                placeholder="Motivo da transferência"
              />
              <button
                className="service-primary"
                disabled={
                  !assignee ||
                  transferReason.trim().length < 3 ||
                  transfer.isPending
                }
                onClick={() =>
                  transfer.mutate({
                    id: active.id,
                    assignedTo: assignee,
                    reason: transferReason.trim(),
                  })
                }
              >
                Confirmar transferência
              </button>
              {!active.assignedTo && me?.email && (
                <button
                  className="service-secondary"
                  onClick={() =>
                    transfer.mutate({
                      id: active.id,
                      assignedTo: me.email!,
                      reason: "Conversa assumida pelo operador",
                    })
                  }
                >
                  Assumir atendimento
                </button>
              )}
            </div>
            {mutationError && (
              <p className="chat-error" role="alert">
                {mutationError.message}
              </p>
            )}
            <div className="chat-messages">
              {messages.data?.map((message: any) => (
                <div
                  className={`chat-bubble ${message.direction === "outbound" ? "outbound" : "inbound"}`}
                  key={message.id}
                >
                  {message.messageType === "image" && message.mediaUrl ? (
                    <img src={message.mediaUrl} alt="Imagem recebida" />
                  ) : message.messageType === "video" && message.mediaUrl ? (
                    <video src={message.mediaUrl} controls />
                  ) : message.messageType === "audio" && message.mediaUrl ? (
                    <audio src={message.mediaUrl} controls />
                  ) : (
                    <p>
                      {message.reactionEmoji
                        ? `Reação: ${message.reactionEmoji}`
                        : message.body || "Evento sem texto"}
                    </p>
                  )}
                  <time>
                    {new Date(message.createdAt).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
              ))}
            </div>
            <div className="chat-composer">
              <input
                value={text}
                onChange={event => setText(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") sendMessage();
                }}
                placeholder="Digite uma resposta"
              />
              <button
                className="service-primary"
                onClick={sendMessage}
                disabled={send.isPending || !text.trim()}
              >
                Enviar
              </button>
            </div>
          </div>
        ) : (
          <Empty
            title="Nenhuma conversa neste estado"
            text="Mensagens recebidas pelo WhatsApp aparecerão aqui."
          />
        )}
      </div>
    </section>
  );
}

function SettingsView() {
  const [section, setSection] = useState<
    "whatsapp" | "preferencias" | "seguranca" | "importacao"
  >("whatsapp");
  return (
    <section
      className={`service-content settings-layout ${section === "importacao" ? "import-settings-layout" : ""}`}
    >
      <aside className="settings-nav">
        <span className="service-kicker">CONFIGURAÇÕES</span>
        {(
          [
            ["whatsapp", "Canais de atendimento"],
            ["preferencias", "Preferências"],
            ["seguranca", "Segurança"],
            ["importacao", "Importação de planilhas"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            className={section === value ? "active" : ""}
            onClick={() => setSection(value)}
          >
            <Settings size={15} /> {label}
          </button>
        ))}
      </aside>
      <div className="settings-panel">
        {section === "whatsapp" ? (
          <ServiceSettings />
        ) : section === "importacao" ? (
          <WorkbookSettings />
        ) : (
          <PersistedSettings section={section} />
        )}
      </div>
    </section>
  );
}
function PersistedSettings({
  section,
}: {
  section: "preferencias" | "seguranca";
}) {
  const q = trpc.operations.settings.useQuery({ key: section });
  const save = trpc.operations.saveSettings.useMutation({
    onSuccess: () => void q.refetch(),
  });
  const value = (q.data || {}) as any;
  const [notifications, setNotifications] = useState(
    value.notifications !== false
  );
  const [confirmClose, setConfirmClose] = useState(
    value.confirmClose !== false
  );
  return (
    <section className="service-content">
      <h2>{section === "preferencias" ? "Preferências" : "Segurança"}</h2>
      <p className="settings-description">
        Configurações salvas no banco do Grupo ABR.
      </p>
      <div className="settings-form">
        <label>
          <input
            type="checkbox"
            checked={notifications}
            onChange={e => setNotifications(e.target.checked)}
          />{" "}
          Receber notificações
        </label>
        <label>
          <input
            type="checkbox"
            checked={confirmClose}
            onChange={e => setConfirmClose(e.target.checked)}
          />{" "}
          Confirmar encerramento
        </label>
        <button
          className="service-primary"
          onClick={() =>
            save.mutate({
              key: section,
              value: { notifications, confirmClose },
            })
          }
        >
          <Check size={15} /> Salvar
        </button>
      </div>
      {section === "seguranca" && (
        <>
          <h3>Perfis de acesso</h3>
          <UserRoles />
        </>
      )}
    </section>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-service">
      <span className="empty-icon">
        <MessageCircle size={26} />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
