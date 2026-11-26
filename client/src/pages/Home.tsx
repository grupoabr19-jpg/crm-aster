import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { UNAUTHED_ERR_MSG } from "@shared/const";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  FileText,
  Filter,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Route,
  Search,
  ShieldCheck,
  ShoppingCart,
  Users,
  X,
} from "lucide-react";
import { FormEvent, useMemo, useState } from "react";
import { demoCrmRepository } from "@/lib/crm/demoRepository";
import { simulateRouting } from "@/lib/crm/routing";
import { OPPORTUNITY_STAGES, type DemoCustomer, type DemoOpportunity, type OpportunityStage, type RoutingRequest, type Segment } from "@/lib/crm/model";

type View = "inicio" | "clientes" | "kanban" | "roteamento";

const navItems: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "inicio", label: "Início", icon: LayoutDashboard },
  { id: "clientes", label: "Clientes", icon: Building2 },
  { id: "kanban", label: "Kanban comercial", icon: ClipboardList },
  { id: "roteamento", label: "Simular roteamento", icon: Route },
];

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function Home() {
  const auth = useAuth();
  const [demoSnapshot] = useState(() => demoCrmRepository.loadSnapshot());
  const [view, setView] = useState<View>("inicio");
  const [customers, setCustomers] = useState<DemoCustomer[]>(demoSnapshot.customers);
  const [opportunities, setOpportunities] = useState<DemoOpportunity[]>(demoSnapshot.opportunities);
  const [search, setSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<DemoCustomer | null>(null);
  const [toast, setToast] = useState("");
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [scenarioDone, setScenarioDone] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const filteredCustomers = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("pt-BR");
    if (!needle) return customers;
    return customers.filter(customer =>
      [customer.name, customer.protocol, customer.city, customer.owner, customer.phone].some(value =>
        value.toLocaleLowerCase("pt-BR").includes(needle),
      ),
    );
  }, [customers, search]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  }

  function updateStage(id: string, stage: OpportunityStage) {
    setOpportunities(current => current.map(item => item.id === id ? { ...item, stage } : item));
    notify(`Etapa alterada localmente para “${stage}” (demonstração).`);
  }

  function runScenario() {
    setScenarioDone(true);
    setOpportunities(current => current.map(item => item.id === "demo-opportunity-001" ? {
      ...item,
      stage: "Venda ganha",
      orderNumber: demoSnapshot.orderScenario.orderNumber,
      nfNumber: demoSnapshot.orderScenario.invoiceNumber,
      nextTask: "Pós-venda demo · conferir recebimento",
    } : item));
    notify("Cenário fictício concluído. Nenhum pedido ou faturamento real foi criado.");
  }

  function createLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const city = String(data.get("city") ?? "").trim();
    const state = String(data.get("state") ?? "SP").trim().toUpperCase();
    const segment = String(data.get("segment") ?? "Varejo") as Segment;
    if (!name || !city || !state) return;

    const serial = String(customers.length + 1).padStart(3, "0");
    const customer: DemoCustomer = {
      id: `demo-customer-new-${Date.now()}`,
      protocol: `ABR-DEMO-N${serial}`,
      name,
      segment,
      city,
      state,
      route: "Aguardando simulação de rota",
      owner: "A definir",
      contactName: "Contato fictício",
      phone: "Não informado",
      lastPurchase: "—",
      lastContact: "Agora · sessão demo",
      tags: ["Lead de demonstração"],
    };
    const opportunity: DemoOpportunity = {
      id: `demo-opportunity-new-${Date.now()}`,
      customerId: customer.id,
      title: "Novo contato — qualificar necessidade",
      stage: "Oportunidade",
      estimatedValue: 0,
      estimatedWeightTons: 0,
      lastInteraction: "Agora · sessão demo",
      nextTask: "Confirmar cidade de entrega e finalidade",
    };
    setCustomers(current => [customer, ...current]);
    setOpportunities(current => [opportunity, ...current]);
    setShowLeadForm(false);
    setView("clientes");
    notify("Lead criado apenas nesta sessão de demonstração.");
  }

  if (auth.loading) {
    return <main className="auth-screen"><div className="auth-card auth-loading"><div className="brand-mark">ABR</div><div className="loading-line" /><div className="loading-line short" /><p>Validando sua sessão segura…</p></div></main>;
  }

  if (!auth.user) {
    const hasSessionError = Boolean(auth.error && auth.error.message !== UNAUTHED_ERR_MSG);
    return <LoginScreen onLogin={startLogin} error={hasSessionError ? "Não foi possível validar a sessão. Tente entrar novamente." : ""} />;
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="brand-lockup"><div className="brand-mark">ABR</div><div><strong>Grupo ABR</strong><span>CRM comercial</span></div><button className="mobile-close icon-button" aria-label="Fechar menu" onClick={() => setMobileNavOpen(false)}><X size={18} /></button></div>
        <div className="workspace-label">ESPAÇO DE TRABALHO</div>
        <nav className="primary-nav" aria-label="Navegação principal">
          {navItems.map(item => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-item ${view === item.id ? "active" : ""}`} onClick={() => { setView(item.id); setMobileNavOpen(false); }}><Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.id === "roteamento" && <span className="nav-count">1</span>}</button>;
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-note"><span className="note-icon"><CircleHelp size={16} /></span><div><strong>Protótipo em demonstração</strong><p>Rotas e registros abaixo são fictícios.</p></div></div>
        <div className="profile-row"><div className="avatar">{auth.user.name?.charAt(0).toUpperCase() ?? "U"}</div><div className="profile-copy"><strong>{auth.user.name || "Usuário autenticado"}</strong><span>{auth.user.email || "Sessão Manus"}</span></div><button className="icon-button logout-button" title="Sair" aria-label="Sair da sessão" onClick={() => void auth.logout()}><LogOut size={16} /></button></div>
      </aside>
      {mobileNavOpen && <button className="mobile-scrim" aria-label="Fechar navegação" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-area">
        <header className="topbar"><div className="topbar-left"><button className="mobile-menu icon-button" aria-label="Abrir menu" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button><div className="breadcrumbs"><span>Grupo ABR</span><span className="crumb-slash">/</span><strong>{navItems.find(item => item.id === view)?.label}</strong></div></div><div className="topbar-actions"><div className="session-pill"><span className="session-dot" /> Sessão autenticada</div><button className="button button-primary button-small" onClick={() => setShowLeadForm(true)}><Plus size={16} /> Novo lead</button></div></header>
        <div className="demo-ribbon"><span className="demo-ribbon-dot" /><strong>AMBIENTE DE DEMONSTRAÇÃO</strong><span>Dados e ações fictícios · sem conexão com Aster, WhatsApp ou PocketBase</span></div>
        <div className="page-content">
          {view === "inicio" && <HomeView opportunities={opportunities} customers={customers} onNavigate={setView} onScenario={runScenario} scenarioDone={scenarioDone} onCustomer={setSelectedCustomer} />}
          {view === "clientes" && <CustomersView customers={filteredCustomers} search={search} onSearch={setSearch} onSelect={setSelectedCustomer} />}
          {view === "kanban" && <KanbanView customers={customers} opportunities={opportunities} onStageChange={updateStage} onScenario={runScenario} scenarioDone={scenarioDone} onCustomer={setSelectedCustomer} />}
          {view === "roteamento" && <RoutingView />}
        </div>
      </main>
      {selectedCustomer && <CustomerDialog customer={selectedCustomer} opportunity={opportunities.find(item => item.customerId === selectedCustomer.id)} onClose={() => setSelectedCustomer(null)} />}
      {showLeadForm && <LeadDialog onClose={() => setShowLeadForm(false)} onSubmit={createLead} />}
      {toast && <div className="toast" role="status"><Check size={17} />{toast}</div>}
    </div>
  );
}

function LoginScreen({ onLogin, error }: { onLogin: () => void; error: string }) {
  const [loginError, setLoginError] = useState("");
  function beginLogin() {
    try { onLogin(); } catch { setLoginError("O login Manus não está configurado para esta origem. Verifique a configuração do projeto."); }
  }
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><div className="brand-mark brand-mark-large">ABR</div><div><strong>Grupo ABR</strong><span>CRM comercial</span></div></div><div className="auth-accent" /><p className="eyebrow">ACESSO CORPORATIVO</p><h1>Da conversa à próxima venda.</h1><p className="auth-description">Entre com sua conta autorizada para explorar o protótipo do CRM do Grupo ABR. Os registros apresentados são apenas dados fictícios de demonstração.</p>{(error || loginError) && <div className="auth-error" role="alert">{loginError || error}</div>}<button className="button button-primary auth-login" onClick={beginLogin}>Entrar com Manus <ArrowRight size={17} /></button><div className="auth-security"><ShieldCheck size={16} /><span>A autenticação é protegida pelo Manus OAuth. Não há usuário de demonstração simulado.</span></div><div className="auth-footer"><span>ABR Azul <i /> ABR Laranja</span><span>Protótipo · sem dados reais</span></div></section><div className="auth-visual"><div className="visual-grid" /><div className="visual-content"><span className="visual-overline">CRM · GRUPO ABR</span><h2>Uma visão clara<br />da operação comercial.</h2><div className="visual-flow"><div className="flow-node"><MessageCircle size={17} /><span>Contato</span></div><div className="flow-arrow" /><div className="flow-node"><Users size={17} /><span>Carteira</span></div><div className="flow-arrow" /><div className="flow-node"><ShoppingCart size={17} /><span>Venda</span></div></div><p>Primeira fatia navegável com clientes, funil e simulação de roteamento.</p></div></div></main>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>{action && <div className="heading-action">{action}</div>}</div>;
}

function HomeView({ opportunities, customers, onNavigate, onScenario, scenarioDone, onCustomer }: {
  opportunities: DemoOpportunity[];
  customers: DemoCustomer[];
  onNavigate: (view: View) => void;
  onScenario: () => void;
  scenarioDone: boolean;
  onCustomer: (customer: DemoCustomer) => void;
}) {
  const openQuotes = opportunities.filter(item => item.stage === "Cotação").length;
  const needsReview = customers.filter(customer => customer.owner === "Em revisão").length;
  const won = opportunities.filter(item => item.stage === "Venda ganha").length;
  const active = opportunities.filter(item => !["Venda ganha", "Perdida"].includes(item.stage)).length;
  return <>
    <PageHeading eyebrow="QUINTA-FEIRA · 26 NOV 2026" title="Bom dia, equipe ABR" description="Visão inicial da operação comercial. Os indicadores abaixo usam apenas fixtures de demonstração." action={<button className="button button-secondary" onClick={() => onNavigate("roteamento")}><Route size={16} /> Simular rota</button>} />
    <div className="metric-grid">
      <MetricCard label="Oportunidades abertas" value={String(active).padStart(2, "0")} meta="Em diferentes etapas" icon={<ClipboardList size={18} />} tone="blue" />
      <MetricCard label="Cotações para retorno" value={String(openQuotes).padStart(2, "0")} meta="Acompanhamento demo" icon={<CalendarClock size={18} />} tone="orange" />
      <MetricCard label="Vendas ganhas · demo" value={String(won).padStart(2, "0")} meta="Não são pedidos reais" icon={<BadgeCheck size={18} />} tone="green" />
      <MetricCard label="Revisão de roteamento" value={String(needsReview).padStart(2, "0")} meta="Exemplo de exceção" icon={<Route size={18} />} tone="slate" />
    </div>
    <div className="dashboard-grid">
      <section className="panel recent-panel"><div className="panel-heading"><div><h2>Atividade comercial</h2><p>Oportunidades fictícias com próxima ação sugerida</p></div><button className="text-button" onClick={() => onNavigate("kanban")}>Abrir Kanban <ArrowRight size={15} /></button></div><div className="activity-list">{opportunities.filter(item => item.stage !== "Perdida").slice(0, 4).map(item => {
        const customer = customers.find(row => row.id === item.customerId);
        return <button className="activity-row" key={item.id} onClick={() => customer && onCustomer(customer)}><div className="activity-icon"><Building2 size={17} /></div><div className="activity-main"><strong>{customer?.name ?? "Cliente de demonstração"}</strong><span>{item.title}</span></div><div className="activity-side"><StageBadge stage={item.stage} /><span>{item.nextTask}</span></div><ArrowRight className="row-arrow" size={16} /></button>;
      })}</div><div className="panel-footnote"><i /> Os dados não estão conectados a uma carteira real.</div></section>
      <section className="panel scenario-panel"><div className="scenario-topline"><span className="scenario-icon"><ShoppingCart size={18} /></span><span className="tag-demo">CENÁRIO FICTÍCIO</span></div><h2>Pedido e primeira NF</h2><p className="scenario-copy">Veja como uma oportunidade pode avançar para venda ganha e abrir o acompanhamento de pós-venda.</p><div className="scenario-timeline"><TimelineItem icon={<Check size={13} />} title="Venda ganha — pedido feito" detail="PED-DEMO-1048 · associação demonstrativa" done={scenarioDone} /><TimelineItem icon={<FileText size={13} />} title="Primeira NF válida" detail="NF-DEMO-771 · documento fictício" done={scenarioDone} /><TimelineItem icon={<CalendarClock size={13} />} title="Pós-venda / recorrência" detail="Tarefa demo: conferir recebimento" done={scenarioDone} /></div><button className="button button-primary scenario-button" onClick={onScenario}>{scenarioDone ? <><Check size={16} /> Cenário demonstrado</> : <>Reproduzir cenário fictício <ArrowRight size={16} /></>}</button><p className="scenario-warning">Nenhum pedido foi enviado ao Aster e nenhum faturamento real ocorreu.</p></section>
    </div>
    <section className="quick-strip"><div className="quick-title"><span className="quick-dot" /><strong>Acesso rápido</strong></div><button onClick={() => onNavigate("clientes")}><Users size={17} /> Consultar clientes <ArrowRight size={15} /></button><button onClick={() => onNavigate("kanban")}><ClipboardList size={17} /> Acompanhar funil <ArrowRight size={15} /></button><button onClick={() => onNavigate("roteamento")}><Route size={17} /> Testar cobertura <ArrowRight size={15} /></button></section>
  </>;
}

function MetricCard({ label, value, meta, icon, tone }: { label: string; value: string; meta: string; icon: React.ReactNode; tone: string }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><span className="metric-label">{label}</span><div className="metric-value-row"><strong>{value}</strong><span className="metric-meta"><ArrowDownRight size={14} /> demo</span></div><span className="metric-caption">{meta}</span></article>;
}

function CustomersView({ customers, search, onSearch, onSelect }: { customers: DemoCustomer[]; search: string; onSearch: (value: string) => void; onSelect: (customer: DemoCustomer) => void }) {
  return <><PageHeading eyebrow="CARTEIRA · DADOS DEMO" title="Clientes" description="Consulte fichas fictícias por nome, protocolo, cidade ou responsável." action={<button className="button button-secondary"><Filter size={16} /> Filtros <ChevronDown size={14} /></button>} /><section className="panel table-panel"><div className="table-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => onSearch(event.target.value)} placeholder="Buscar cliente ou protocolo…" aria-label="Buscar cliente ou protocolo" /></div><span className="result-count">{customers.length} registros de demonstração</span></div><div className="table-scroll"><table><thead><tr><th>CLIENTE</th><th>PROTOCOLO</th><th>SEGMENTO</th><th>ROTA / CIDADE</th><th>RESPONSÁVEL DEMO</th><th>ÚLTIMO CONTATO</th><th aria-label="Abrir ficha" /></tr></thead><tbody>{customers.map(customer => <tr key={customer.id} onClick={() => onSelect(customer)} tabIndex={0} onKeyDown={event => { if (event.key === "Enter") onSelect(customer); }}><td><div className="customer-name-cell"><div className="customer-avatar">{customer.name.slice(0, 1)}</div><div><strong>{customer.name}</strong><span>{customer.city}, {customer.state}</span></div></div></td><td><code>{customer.protocol}</code></td><td><span className={`segment-badge ${customer.segment === "Atacado" ? "wholesale" : "retail"}`}>{customer.segment}</span></td><td><span className="cell-main">{customer.route.split(" · ")[0]}</span><span className="cell-sub">{customer.route.split(" · ")[1] ?? ""}</span></td><td><span className={`owner-cell ${customer.owner === "Em revisão" ? "needs-review" : ""}`}>{customer.owner}</span></td><td>{customer.lastContact}</td><td><button className="row-action" aria-label={`Abrir ${customer.name}`} onClick={event => { event.stopPropagation(); onSelect(customer); }}><ArrowRight size={16} /></button></td></tr>)}</tbody></table>{customers.length === 0 && <div className="empty-state"><Search size={20} /><strong>Nenhum cliente encontrado</strong><span>Revise o nome, protocolo ou cidade pesquisados.</span></div>}</div><div className="table-footnote"><ShieldCheck size={15} /> Todos os registros desta tela são fictícios e permanecem apenas nesta sessão.</div></section></>;
}

function KanbanView({ customers, opportunities, onStageChange, onScenario, scenarioDone, onCustomer }: {
  customers: DemoCustomer[];
  opportunities: DemoOpportunity[];
  onStageChange: (id: string, stage: OpportunityStage) => void;
  onScenario: () => void;
  scenarioDone: boolean;
  onCustomer: (customer: DemoCustomer) => void;
}) {
  return <><PageHeading eyebrow="VENDAS · FUNIL DEMONSTRATIVO" title="Kanban comercial" description="Etapas e cartões de exemplo. Use o seletor acessível para mover um cartão entre etapas." action={<button className="button button-secondary" onClick={onScenario}><Activity size={16} /> {scenarioDone ? "Cenário já demonstrado" : "Testar venda + NF"}</button>} /><div className="kanban-notice"><CircleHelp size={16} /><span>Alterações no funil são locais à sessão. Nenhum pedido, cotação ou faturamento é gravado.</span></div><div className="kanban-board">{OPPORTUNITY_STAGES.map((stage, index) => {
    const items = opportunities.filter(item => item.stage === stage);
    return <section className="kanban-column" key={stage}><header className="column-heading"><span className={`stage-marker stage-${index}`} /><div><h2>{stage}</h2><span>{items.length} cartão{items.length === 1 ? "" : "s"}</span></div><button className="icon-button" aria-label={`Mais opções: ${stage}`}><MoreHorizontal size={18} /></button></header><div className="column-cards">{items.map(item => {
      const customer = customers.find(row => row.id === item.customerId);
      if (!customer) return null;
      return <article className={`opportunity-card ${item.id === "demo-opportunity-001" ? "featured-card" : ""}`} key={item.id}><div className="card-topline"><span className="card-protocol">{customer.protocol}</span><button className="icon-button tiny" aria-label="Opções do cartão"><MoreHorizontal size={16} /></button></div><button className="card-client" onClick={() => onCustomer(customer)}>{customer.name}</button><p className="card-title">{item.title}</p><div className="card-values"><strong>{item.estimatedValue ? money(item.estimatedValue) : "Valor a definir"}</strong><span>{item.estimatedWeightTons ? `${item.estimatedWeightTons.toFixed(1).replace(".", ",")} t · demo` : "Peso pendente"}</span></div><div className="card-owner"><div className="owner-avatar">{customer.owner.slice(0, 1)}</div><span>{customer.owner}</span><span className="card-city">{customer.city}/{customer.state}</span></div>{item.orderNumber && <div className="order-chip"><ShoppingCart size={13} /> {item.orderNumber} {item.nfNumber && <><span>·</span><FileText size={13} />{item.nfNumber}</>}</div>}<div className="card-next"><CalendarClock size={14} /><span>{item.nextTask}</span></div><label className="move-select-label" htmlFor={`stage-${item.id}`}>Mover cartão</label><select id={`stage-${item.id}`} value={item.stage} onChange={event => onStageChange(item.id, event.target.value as OpportunityStage)} aria-label={`Mover ${customer.name} para outra etapa`}>{OPPORTUNITY_STAGES.map(option => <option key={option} value={option}>{option}</option>)}</select></article>;
    })}{items.length === 0 && <div className="column-empty">Nenhuma oportunidade nesta etapa.</div>}</div></section>;
  })}</div></>;
}

function RoutingView() {
  const [form, setForm] = useState<RoutingRequest>({ city: "Cambuí", state: "MG", segment: "Varejo", salesFunction: "VARE", ddd: "35" });
  const [result, setResult] = useState<ReturnType<typeof simulateRouting> | null>(null);
  function set<K extends keyof RoutingRequest>(key: K, value: RoutingRequest[K]) { setForm(current => ({ ...current, [key]: value })); }
  const functions = form.segment === "Atacado" ? ["Atacado"] : ["VAREXT", "VARE", "VCORP", "Construção Civil"];
  return <><PageHeading eyebrow="TERRITÓRIO · SIMULAÇÃO" title="Simular roteamento" description="Teste uma combinação de entrega, segmento e função contra uma tabela de exemplos fictícios." /><div className="routing-alert"><Route size={17} /><div><strong>Mapa de rotas não conectado</strong><span>Esta tabela não foi importada nem homologada com os dados reais do Grupo ABR.</span></div><span className="demo-status">Somente demo</span></div><div className="routing-layout"><section className="panel routing-form-panel"><div className="panel-heading"><div><h2>Dados para simulação</h2><p>O destino de entrega tem prioridade sobre DDD.</p></div><span className="step-counter">01 / 02</span></div><form onSubmit={event => { event.preventDefault(); setResult(simulateRouting(form)); }}><div className="form-grid"><label className="field"><span>Cidade de entrega</span><input value={form.city} onChange={event => set("city", event.target.value)} placeholder="Ex.: Campinas" /></label><label className="field field-small"><span>UF</span><select value={form.state} onChange={event => set("state", event.target.value)}><option>MG</option><option>SP</option><option>RJ</option><option>PR</option><option>ES</option></select></label><label className="field"><span>Segmento</span><select value={form.segment} onChange={event => { const segment = event.target.value as Segment; set("segment", segment); set("salesFunction", segment === "Atacado" ? "Atacado" : "VARE"); }}><option>Varejo</option><option>Atacado</option></select></label><label className="field"><span>Função comercial</span><select value={functions.includes(form.salesFunction) ? form.salesFunction : ""} onChange={event => set("salesFunction", event.target.value)}>{functions.map(fn => <option key={fn}>{fn}</option>)}</select></label><label className="field"><span>DDD <small>auxiliar</small></span><input value={form.ddd ?? ""} onChange={event => set("ddd", event.target.value)} placeholder="Ex.: 19" inputMode="numeric" /></label></div><div className="routing-actions"><button className="button button-primary" type="submit"><Route size={16} /> Calcular responsável</button><span>Resultado não altera carteira nem escala.</span></div></form>{result && <div className={`routing-result ${result.status === "assigned" ? "assigned" : "review"}`} role="status"><div className="result-icon">{result.status === "assigned" ? <BadgeCheck size={21} /> : <CircleHelp size={21} />}</div><div className="result-main"><span className="result-eyebrow">{result.status === "assigned" ? "RESPONSÁVEL ENCONTRADO · DEMO" : "REVISÃO HUMANA NECESSÁRIA"}</span><strong>{result.owner ?? result.reason}</strong>{result.owner && <span>{result.team} · {result.route}</span>}<p>{result.note}</p></div></div>}</section><aside className="panel routing-rules-panel"><div className="panel-heading"><div><h2>Regras representadas</h2><p>Exemplos didáticos, não cobertura real</p></div><span className="rules-icon"><ShieldCheck size={17} /></span></div><ul className="rules-list"><li><span className="rule-number">1</span><div><strong>Cidade + UF primeiro</strong><p>DDD é indício auxiliar, especialmente no atacado.</p></div></li><li><span className="rule-number">2</span><div><strong>Segmento e função</strong><p>VARE, VCORP, VAREXT, Construção Civil ou Atacado.</p></div></li><li><span className="rule-number">3</span><div><strong>Ambiguidade vai para revisão</strong><p>Sem cobertura ou com dois responsáveis elegíveis, não atribuir automaticamente.</p></div></li></ul><div className="example-callout"><strong>Teste um conflito</strong><span>Itatiba / SP · Varejo · VARE retorna revisão humana na fixture.</span><button className="text-button" onClick={() => { setForm({ city: "Itatiba", state: "SP", segment: "Varejo", salesFunction: "VARE", ddd: "11" }); setResult(simulateRouting({ city: "Itatiba", state: "SP", segment: "Varejo", salesFunction: "VARE", ddd: "11" })); }}>Carregar exemplo <ArrowRight size={14} /></button></div></aside></div><p className="routing-footnote">Toda regra exibida é simulada. Publicação de rota exige validação humana da planilha, da função, da escala e da vigência.</p></>;
}

function StageBadge({ stage }: { stage: OpportunityStage }) {
  const className = stage === "Venda ganha" ? "won" : stage === "Perdida" ? "lost" : stage === "Cotação" ? "quote" : "open";
  return <span className={`stage-badge ${className}`}><i />{stage}</span>;
}

function TimelineItem({ icon, title, detail, done }: { icon: React.ReactNode; title: string; detail: string; done: boolean }) {
  return <div className={`timeline-item ${done ? "done" : ""}`}><span className="timeline-icon">{icon}</span><div><strong>{title}</strong><span>{detail}</span></div></div>;
}

function CustomerDialog({ customer, opportunity, onClose }: { customer: DemoCustomer; opportunity?: DemoOpportunity; onClose: () => void }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="customer-dialog" role="dialog" aria-modal="true" aria-labelledby="customer-dialog-title"><header className="dialog-header"><div><span className="eyebrow">FICHA DE DEMONSTRAÇÃO</span><button className="icon-button dialog-close" aria-label="Fechar ficha" onClick={onClose}><X size={19} /></button></div><div className="dialog-customer-title"><div className="customer-avatar large">{customer.name.slice(0, 1)}</div><div><h2 id="customer-dialog-title">{customer.name}</h2><span>{customer.city}, {customer.state} · {customer.segment}</span></div></div><div className="dialog-tags">{customer.tags.map(tag => <span key={tag}>{tag}</span>)}</div></header><div className="dialog-body"><div className="detail-grid"><Detail label="Protocolo demo" value={customer.protocol} /><Detail label="Responsável demo" value={customer.owner} /><Detail label="Rota fictícia" value={customer.route} /><Detail label="Contato" value={customer.contactName} /><Detail label="Telefone sintético" value={customer.phone} /><Detail label="Último contato" value={customer.lastContact} /></div><div className="detail-section"><h3>Oportunidade vinculada</h3>{opportunity ? <div className="detail-opportunity"><StageBadge stage={opportunity.stage} /><strong>{opportunity.title}</strong><span>{opportunity.estimatedValue ? money(opportunity.estimatedValue) : "Valor a definir"}</span>{opportunity.orderNumber && <p><ShoppingCart size={15} /> {opportunity.orderNumber} <span>·</span> <FileText size={15} /> {opportunity.nfNumber} <em>fixtures</em></p>}</div> : <div className="detail-empty">Nenhum cartão fictício associado.</div>}</div><div className="dialog-disclaimer"><ShieldCheck size={16} /><span>Ficha e contatos são fictícios. Alterações não persistem nem representam dados do Aster.</span></div></div><footer className="dialog-footer"><button className="button button-secondary" onClick={onClose}>Fechar ficha</button><button className="button button-primary" onClick={() => { onClose(); }}>Abrir Kanban <ArrowRight size={15} /></button></footer></section></div>;
}

function Detail({ label, value }: { label: string; value: string }) { return <div className="detail-item"><span>{label}</span><strong>{value}</strong></div>; }

function LeadDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="lead-dialog" role="dialog" aria-modal="true" aria-labelledby="lead-dialog-title"><header className="dialog-header"><div><span className="eyebrow">SOMENTE ESTA SESSÃO</span><button className="icon-button dialog-close" aria-label="Fechar formulário" onClick={onClose}><X size={19} /></button></div><h2 id="lead-dialog-title">Novo lead de demonstração</h2><p>Este registro será temporário e não será enviado a nenhuma integração.</p></header><form onSubmit={onSubmit}><label className="field"><span>Nome da empresa / obra</span><input name="name" required autoFocus placeholder="Ex.: Obra fictícia Primavera" /></label><div className="form-grid"><label className="field"><span>Cidade de entrega</span><input name="city" required placeholder="Cidade" /></label><label className="field field-small"><span>UF</span><select name="state"><option>SP</option><option>MG</option><option>RJ</option><option>PR</option><option>ES</option></select></label></div><label className="field"><span>Segmento</span><select name="segment"><option>Varejo</option><option>Atacado</option></select></label><p className="form-helper">O lead recebe um protocolo de fixture e fica apenas na memória da página.</p><div className="dialog-footer"><button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button button-primary"><Plus size={16} /> Criar lead demo</button></div></form></section></div>;
}
