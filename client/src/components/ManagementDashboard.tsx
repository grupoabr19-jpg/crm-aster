import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { trpc } from "@/lib/trpc";
import "./management-dashboard.css";

export type DashboardTab = "attendance" | "sales" | "ranking" | "nps";
type PeriodPreset = "today" | "yesterday" | "thisWeek" | "lastWeek" | "7d" | "30d" | "thisMonth" | "lastMonth" | "custom";
type CallbackQueueItem = {
  id: string;
  dueAt: string | Date;
  contactName: string;
  phone: string | null;
  regionName: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  handledBy: string | null;
  responsibleSeller: string | null;
  title: string;
  overdue: boolean;
  upcoming: boolean;
};

function dateRange(month: string) {
  const [year, value] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, value - 1, 1));
  const end = new Date(Date.UTC(year, value, 0));
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

function localDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function presetRange(preset: PeriodPreset, customStart: string, customEnd: string) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (preset === "today") return { startDate: localDate(end), endDate: localDate(end) };
  if (preset === "yesterday") {
    end.setDate(end.getDate() - 1);
    return { startDate: localDate(end), endDate: localDate(end) };
  }
  if (preset === "thisWeek" || preset === "lastWeek") {
    const start = new Date(end);
    const offset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - offset - (preset === "lastWeek" ? 7 : 0));
    const finish = new Date(start);
    if (preset === "lastWeek") finish.setDate(finish.getDate() + 6); else finish.setTime(end.getTime());
    return { startDate: localDate(start), endDate: localDate(finish) };
  }
  if (preset === "7d" || preset === "30d") {
    const start = new Date(end);
    start.setDate(start.getDate() - (preset === "7d" ? 6 : 29));
    return { startDate: localDate(start), endDate: localDate(end) };
  }
  if (preset === "thisMonth") return dateRange(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`);
  if (preset === "lastMonth") return dateRange(`${today.getFullYear()}-${String(today.getMonth()).padStart(2, "0")}`);
  return { startDate: customStart, endDate: customEnd };
}

function currency(value: number | string | null | undefined) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Number(value ?? 0));
}

function number(value: number | string | null | undefined, digits = 0) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(Number(value ?? 0));
}

export default function ManagementDashboard({ onOpenConversation, tab = "attendance" }: { onOpenConversation?: (phone: string) => void; tab?: DashboardTab }) {
  const today = localDate(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("thisMonth");
  const [customStart, setCustomStart] = useState(monthStart);
  const [customEnd, setCustomEnd] = useState(today);
  const [rankingGroup, setRankingGroup] = useState<"retail" | "wholesale" | "representatives" | "scrap" | null>("retail");
  const [departmentId, setDepartmentId] = useState("");
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState<"all" | "open" | "waiting" | "closed">("all");
  const [sector, setSector] = useState("");
  const [seller, setSeller] = useState("");
  const range = useMemo(() => presetRange(periodPreset, customStart, customEnd), [periodPreset, customStart, customEnd]);
  const dashboard = trpc.management.dashboard.useQuery({
    ...range,
    departmentId: departmentId || undefined,
    userId: userId ? Number(userId) : undefined,
    status,
    sector: sector || undefined,
    seller: seller || undefined,
  }, { refetchInterval: 60_000 });
  const callbackQueue = trpc.conversations.callbackQueue.useQuery(undefined, { refetchInterval: 60_000 });
  const data = dashboard.data;
  const summary = data?.attendance.summary;
  const sales = data?.sales;

  return <section className="management-dashboard">
    <header className="management-dashboard-header">
      <div><span className="management-kicker">GESTÃO · INDICADORES REAIS</span><h2>Dashboard gerencial</h2><p>Atendimento, satisfação e vendas com base nos registros do CRM e no faturamento importado.</p></div>
      <label className="management-filter"><span>Período</span><select aria-label="Período do dashboard" value={periodPreset} onChange={event => setPeriodPreset(event.target.value as PeriodPreset)}><option value="today">Hoje</option><option value="yesterday">Ontem</option><option value="thisWeek">Esta semana</option><option value="lastWeek">Semana passada</option><option value="7d">Últimos 7 dias</option><option value="30d">Últimos 30 dias</option><option value="thisMonth">Mês atual</option><option value="lastMonth">Mês anterior</option><option value="custom">Personalizado</option></select></label>
    </header>

    <div className="management-filters">
      {periodPreset === "custom" && <>
        <label><span>Data inicial</span><input type="date" value={customStart} max={customEnd} onChange={event => setCustomStart(event.target.value)} /></label>
        <label><span>Data final</span><input type="date" value={customEnd} min={customStart} onChange={event => setCustomEnd(event.target.value)} /></label>
      </>}
      <label><span>Departamento</span><select value={departmentId} onChange={event => setDepartmentId(event.target.value)}><option value="">Todos</option>{data?.options.departments.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label>
      <label><span>Colaborador</span><select value={userId} onChange={event => setUserId(event.target.value)}><option value="">Todos</option>{data?.options.users.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label>
      <label><span>Situação</span><select value={status} onChange={event => setStatus(event.target.value as typeof status)}><option value="all">Todas</option><option value="open">Em andamento</option><option value="waiting">Pendentes</option><option value="closed">Encerradas</option></select></label>
      {(tab === "sales" || tab === "ranking") && <>
        <label><span>Setor comercial</span><select value={sector} onChange={event => setSector(event.target.value)}><option value="">Todos</option>{sales?.bySector.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}</select></label>
        <label><span>Vendedor</span><select value={seller} onChange={event => setSeller(event.target.value)}><option value="">Todos</option>{sales?.bySeller.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}</select></label>
      </>}
    </div>

    <div className="management-dashboard-actions"><button className="management-refresh" onClick={() => void dashboard.refetch()} disabled={dashboard.isFetching}>Atualizar</button></div>

    {dashboard.isLoading ? <div className="management-state">Carregando indicadores…</div>
      : dashboard.error ? <div className="management-state is-error" role="alert">{dashboard.error.message}</div>
      : tab === "attendance" ? <div className="management-dashboard-content">
        <div className="management-kpis">
          <Kpi label="Atendimentos" value={number(summary?.total)} />
          <Kpi label="Em andamento" value={number(summary?.in_progress)} />
          <Kpi label="Encerrados" value={number(summary?.closed)} />
          <Kpi label="Pendentes" value={number(summary?.pending)} />
          <Kpi label="Transferências" value={number(data?.attendance.transferCount)} detail="No período selecionado" />
          <Kpi label="Por contingência" value={number(data?.attendance.contingencyTransferCount)} />
          <Kpi label="Assumidos por colaboradores" value={data?.attendance.humanActivityAvailable ? number(data.attendance.humanAssumedCount) : "Sem dados históricos"} />
          <Kpi label="Com resposta humana" value={data?.attendance.humanActivityAvailable ? number(data.attendance.attendants.reduce((sum, row) => sum + row.total, 0)) : "Sem dados históricos"} />
          <Kpi label="Aguardando atendimento humano" value={number(summary?.awaiting_human)} />
          <Kpi label="Sem responsável individual" value={number(summary?.without_assignee)} />
          <Kpi label="Retornos agendados" value={number(data?.attendance.callbacks.scheduled)} />
          <Kpi label="Retornos atrasados" value={number(data?.attendance.callbacks.overdue)} />
          <Kpi label="Retornos concluídos" value={number(data?.attendance.callbacks.completed)} />
          <Kpi label="Tempo médio de atendimento" value={summary?.average_handling_minutes == null ? "Sem dados" : `${number(summary.average_handling_minutes, 1)} min`} />
          <Kpi label="Primeira resposta" value={summary?.average_first_response_minutes == null ? "Sem dados" : `${number(summary.average_first_response_minutes, 1)} min`} />
          <Kpi label="Sem retorno" value={number(summary?.no_return)} />
          <Kpi label="Resolução" value={summary?.resolution_rate == null ? "Sem dados" : `${number(summary.resolution_rate, 1)}%`} />
          <Kpi label="SLA · primeira resposta" value={summary?.first_sla_rate == null ? "Sem dados" : `${number(summary.first_sla_rate, 1)}%`} />
          <Kpi label="SLA · resolução" value={summary?.resolution_sla_rate == null ? "Sem dados" : `${number(summary.resolution_sla_rate, 1)}%`} />
          <Kpi label="Nota média" value={summary?.average_satisfaction == null ? "—" : `${number(summary.average_satisfaction, 1)}/10`} />
          <Kpi label="NPS" value={summary?.nps_responses ? number(summary.nps) : "—"} detail={`${number(summary?.nps_responses)} respostas`} />
          <Kpi label="Pesquisas disparadas" value={number(data?.attendance.satisfactionDispatch.dispatched)} />
          <Kpi label="Pesquisas entregues" value={number(data?.attendance.satisfactionDispatch.delivered)} />
          <Kpi label="Pesquisas respondidas" value={number(data?.attendance.satisfactionDispatch.responded)} />
          <Kpi label="Taxa de resposta" value={data?.attendance.satisfactionDispatch.responseRate == null ? "Sem dados" : `${number(data.attendance.satisfactionDispatch.responseRate, 1)}%`} />
        </div>
        <section className="management-panel management-callbacks"><h3>Retornos comerciais</h3>{callbackQueue.isLoading ? <Empty>Carregando retornos...</Empty> : callbackQueue.error ? <Empty>Não foi possível carregar retornos: {callbackQueue.error.message}</Empty> : callbackQueue.data?.length ? <div className="management-table-wrap"><table><thead><tr><th>Prazo</th><th>Cliente</th><th>Telefone</th><th>Região</th><th>Vendedor territorial</th><th>Responsável atual</th><th>Atendido por</th><th>Motivo</th></tr></thead><tbody>{(callbackQueue.data as CallbackQueueItem[]).slice(0,12).map(item => <tr key={item.id} className={item.overdue ? "callback-overdue" : item.upcoming ? "callback-upcoming" : ""}><td>{new Date(item.dueAt).toLocaleString("pt-BR")}{item.overdue ? " · Atrasado" : item.upcoming ? " · Próximo" : ""}</td><td>{item.contactName}</td><td>{item.phone}</td><td>{item.regionName || "Sem região"}</td><td>{item.responsibleSeller || "Sem vendedor territorial"}</td><td>{item.assignedName || item.assignedTo || "Fila do departamento"}</td><td>{item.handledBy || "—"}</td><td>{item.title}</td></tr>)}</tbody></table></div> : <Empty>Sem retornos pendentes.</Empty>}</section>
        <div className="management-panels-grid">
          <section className="management-panel">
            <h3>Atendimento por departamento</h3>
            {data?.attendance.departments.length ? <div className="management-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.attendance.departments} margin={{ top: 10, right: 12, bottom: 4, left: -16 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="total" name="Atendimentos" fill="#4770dd" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty>Sem atendimentos no período.</Empty>}
            <div className="management-table-wrap"><table><thead><tr><th>Departamento</th><th>Recebidos</th><th>Em andamento</th><th>Aguardando humano</th><th>Sem responsável</th><th>Encerrados</th><th>Transferidos</th><th>Por contingência</th><th>Retornos</th><th>Atrasados</th><th>Tempo médio</th><th>SLA 1ª resposta</th><th>SLA resolução</th><th>NPS</th></tr></thead><tbody>{data?.attendance.departments.map(row => <tr key={row.name}><td>{row.name}</td><td>{number(row.total)}</td><td>{number(row.in_progress)}</td><td>{number(row.awaiting_human)}</td><td>{number(row.without_assignee)}</td><td>{number(row.closed)}</td><td>{number(row.transfers)}</td><td>{number(row.contingency_transfers)}</td><td>{number(row.callbacks)}</td><td>{number(row.overdue_callbacks)}</td><td>{row.average_handling_minutes == null ? "—" : `${number(row.average_handling_minutes, 1)} min`}</td><td>{row.first_sla_rate == null ? "—" : `${number(row.first_sla_rate, 1)}%`}</td><td>{row.resolution_sla_rate == null ? "—" : `${number(row.resolution_sla_rate, 1)}%`}</td><td>{row.survey_responses ? number(row.nps, 1) : "—"}</td></tr>)}</tbody></table></div>
          </section>
          <section className="management-panel"><h3>Produtividade por colaborador</h3>
            <div className="management-table-wrap"><table><thead><tr><th>Colaborador</th><th>Conversas realizadas</th><th>Assumidas</th><th>Respostas enviadas</th><th>Encerradas</th><th>Pendentes</th><th>1ª resposta média</th><th>Avaliação</th><th>NPS</th></tr></thead><tbody>{data?.attendance.attendants.map(row => <tr key={row.email ?? row.name}><td>{row.name}</td><td>{number(row.total)}</td><td>{number(row.assumed)}</td><td>{number(row.replies)}</td><td>{number(row.closed)}</td><td>{number(row.pending)}</td><td>{row.average_response_minutes == null ? "—" : `${number(row.average_response_minutes, 1)} min`}</td><td>{row.average_satisfaction == null ? "—" : `${number(row.average_satisfaction, 1)}/10`}</td><td>{row.survey_responses ? number(row.nps, 1) : "—"}</td></tr>)}</tbody></table>{!data?.attendance.attendants.length && <Empty>Sem histórico confiável de respostas humanas por colaborador neste período.</Empty>}</div>
          </section>
        </div>
      </div> : tab === "sales" ? <div className="management-dashboard-content">
        <div className="management-kpis">
          <Kpi label="Faturamento importado" value={sales?.dataAvailable ? currency(sales.revenue) : "Sem dados no período"} />
          <Kpi label="Pedidos" value={sales?.dataAvailable ? number(sales.orders) : "—"} />
          <Kpi label="Ticket médio" value={sales?.dataAvailable ? currency(sales.averageOrder) : "—"} />
          <Kpi label="Volume vendido" value={sales?.dataAvailable ? `${number(sales.weight, 3)} kg` : "Sem dados"} />
          <Kpi label="Preço médio por kg" value={sales?.averagePricePerKg == null ? "Sem dados de peso" : currency(sales.averagePricePerKg)} />
          <Kpi label="Clientes ativos no período" value={sales?.dataAvailable ? number(sales.activeCustomers) : "Sem dados"} />
          <Kpi label="Novos clientes" value={sales?.dataAvailable ? number(sales.newCustomers) : "Sem dados"} detail="Primeira venda registrada no CRM" />
          <Kpi label="Margem de contribuição" value={sales?.marginAvailable ? "Disponível" : "Sem dados confiáveis"} />
          <Kpi label="Cancelamentos e devoluções" value={sales?.cancellationsAvailable ? "Considerados" : "Não registrados na fonte"} />
          <Kpi label="Meta geral" value={sales?.target ? currency(sales.target) : "Sem meta cadastrada"} />
          <Kpi label="Atingimento geral" value={!sales?.dataAvailable ? "Sem dados no período" : sales.target ? `${number(sales.attainment, 1)}%` : "—"} />
          <Kpi label="Comparação com período anterior" value={sales?.revenueChange == null ? "Sem comparação" : `${sales.revenueChange >= 0 ? "+" : ""}${number(sales.revenueChange, 1)}%`} detail={sales?.previousDataAvailable ? `Anterior: ${currency(sales.previousRevenue)}` : "Anterior: sem dados importados"} />
          <Kpi label="Dados atualizados" value={sales?.lastUpdatedAt ? new Date(sales.lastUpdatedAt).toLocaleString("pt-BR") : "Sem registro de atualização"} />
        </div>
        <div className="management-panels-grid">
          <section className="management-panel"><h3>Evolução do faturamento</h3>{sales?.trend.length ? <div className="management-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={sales.trend} margin={{ top: 10, right: 18, bottom: 4, left: 8 }}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tickFormatter={value => `${Math.round(Number(value) / 1000)} mil`} tick={{ fontSize: 11 }} /><Tooltip formatter={value => currency(Number(value))} /><Line type="monotone" dataKey="revenue" name="Faturamento" stroke="#286b50" strokeWidth={3} dot={{ r: 4 }} /></LineChart></ResponsiveContainer></div> : <Empty>Sem faturamento importado no período.</Empty>}</section>
          <section className="management-panel"><h3>Faturamento por setor</h3>{sales?.bySector.length ? <div className="management-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={sales.bySector} margin={{ top: 10, right: 12, bottom: 4, left: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis tickFormatter={value => `${Math.round(Number(value) / 1000)} mil`} tick={{ fontSize: 11 }} /><Tooltip formatter={value => currency(Number(value))} /><Bar dataKey="revenue" name="Faturamento" fill="#e58b39" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty>Sem vendas por setor no período.</Empty>}
            <div className="management-table-wrap"><table><thead><tr><th>Setor</th><th>Faturamento</th><th>Peso (kg)</th><th>Preço/kg</th><th>Pedidos</th><th>Ticket médio</th><th>Clientes</th><th>Novos</th><th>Participação</th><th>Meta</th><th>Atingimento</th></tr></thead><tbody>{sales?.bySector.map(row => <tr key={row.name}><td>{row.name}</td><td>{currency(row.revenue)}</td><td>{number(row.weight, 3)}</td><td>{row.averagePricePerKg == null ? "—" : currency(row.averagePricePerKg)}</td><td>{number(row.orders)}</td><td>{row.averageOrder == null ? "—" : currency(row.averageOrder)}</td><td>{number(row.activeCustomers)}</td><td>{number(row.newCustomers)}</td><td>{sales.revenue ? `${number(row.revenue / sales.revenue * 100, 1)}%` : "—"}</td><td>{row.target ? currency(row.target) : "—"}</td><td>{row.attainment == null ? "Sem meta" : `${number(row.attainment, 1)}%`}</td></tr>)}</tbody></table></div>
          </section>
        </div>
      </div> : tab === "nps" ? <NpsPanel data={data?.nps} onOpenConversation={onOpenConversation} />
      : <div className="management-dashboard-content"><section className="management-panel">
        <div className="management-panel-heading"><div><h3>Ranking comercial</h3><p>Classificacao por faturamento e atingimento de meta em cada canal.</p></div></div>
        <div className="ranking-groups">{([
          ["retail", "Varejo", ["VARE"]],
          ["wholesale", "Atacado", ["ATF"]],
          ["representatives", "Representantes", ["ATR"]],
          ["scrap", "INT Sucata", ["INT SUCATA"]],
        ] as const).map(([key, label, codes]) => {
          const allowedCodes: readonly string[] = codes;
          const rows = (sales?.ranking ?? []).filter(row => allowedCodes.includes(row.sectorCode)).sort((a, b) => b.revenue - a.revenue);
          return <details className="ranking-group" key={key} open={rankingGroup === key} onToggle={event => { const isOpen = (event.currentTarget as HTMLDetailsElement).open; setRankingGroup(current => isOpen ? key : current === key ? null : current); }}>
            <summary><span>{label}</span><small>{rows.length} colaboradores</small></summary>
            <div className="management-table-wrap"><table><thead><tr><th>Posi&ccedil;&atilde;o</th><th>Colaborador</th><th>Canal</th><th>Meta</th><th>Realizado</th><th>Atingimento</th><th>Volume (kg)</th><th>Pedidos</th><th>Ticket m&eacute;dio</th><th>Clientes</th><th>Novos</th><th>Varia&ccedil;&atilde;o</th></tr></thead><tbody>{rows.map((row,index) => <tr key={`${row.name}:${row.sectorCode}`}><td>{index + 1}&ordm;</td><td>{row.name}</td><td>{row.sectorCode}</td><td>{row.categoryTargetUnavailable ? "Meta geral sem divis\u00e3o por canal" : row.target ? currency(row.target) : "Sem meta"}</td><td>{currency(row.revenue)}</td><td>{row.attainment == null ? "\u2014" : `${number(row.attainment, 1)}%`}</td><td>{number(row.weight, 3)}</td><td>{number(row.orders)}</td><td>{row.averageOrder == null ? "\u2014" : currency(row.averageOrder)}</td><td>{number(row.activeCustomers)}</td><td>{number(row.newCustomers)}</td><td>{row.revenueChange == null ? "Sem compara\u00e7\u00e3o" : `${row.revenueChange >= 0 ? "+" : ""}${number(row.revenueChange, 1)}%`}</td></tr>)}</tbody></table>{!rows.length && <Empty>Sem vendas importadas para {label.toLocaleLowerCase("pt-BR")} neste per&iacute;odo.</Empty>}</div>
          </details>;
        })}</div>
      </section></div>}
  </section>;
}

function NpsPanel({ data, onOpenConversation }: { data?: { summary?: any; alerts?: any[] }; onOpenConversation?: (phone: string) => void }) {
  const summary = data?.summary;
  const alerts = data?.alerts ?? [];
  return <div className="management-dashboard-content nps-dashboard-content">
    <div className="management-kpis">
      <Kpi label="NPS" value={summary?.nps == null ? "—" : number(summary.nps, 1)} detail="Promotores menos detratores" />
      <Kpi label="Nota média" value={summary?.average == null ? "—" : `${number(summary.average, 1)}/10`} />
      <Kpi label="Respostas" value={number(summary?.responses)} />
      <Kpi label="Promotores" value={number(summary?.promoters)} detail="Notas 9 e 10" />
      <Kpi label="Neutros" value={number(summary?.passives)} detail="Notas 7 e 8" />
      <Kpi label="Alertas de contato" value={number(summary?.alerts)} detail="NPS, atendimento, entrega e SAC" />
    </div>
    <section className="management-panel nps-alert-panel">
      <div className="management-panel-heading"><div><h3>Respostas negativas — contato para resolução</h3><p>NPS de 0 a 6; pesquisas de atendimento, entrega e SAC de 1 a 3. Leia o relato e retorne ao cliente.</p></div><span className="nps-alert-count">{number(alerts.length)} alertas</span></div>
      <div className="management-table-wrap"><table><thead><tr><th>Data</th><th>Pesquisa</th><th>Cliente</th><th>Telefone</th><th>Nota</th><th>Departamento</th><th>Colaborador</th><th>Resposta do cliente</th><th>Ação</th></tr></thead><tbody>
        {alerts.map(item => <tr key={`${item.surveyType}:${item.id}`} className="nps-detractor-row"><td>{item.respondedAt ? new Date(item.respondedAt).toLocaleString("pt-BR") : "—"}</td><td>{item.surveyLabel}</td><td>{item.contactName || "Contato sem nome"}</td><td>{item.phone || "—"}</td><td><span className="nps-score-badge">{item.score == null ? "Sem nota" : `${item.score}${["nps","manual_nps"].includes(item.surveyType) ? "/10" : "/5"}`}</span></td><td>{item.department || "Sem departamento"}</td><td>{item.collaborator || "Sem colaborador"}</td><td className="nps-answer">{item.comment?.trim() || (item.score == null ? "Problema ainda não confirmado como resolvido." : `Nota ${item.score} sem comentário adicional.`)}</td><td>{item.phone && onOpenConversation ? <button className="nps-open-conversation" onClick={() => onOpenConversation(String(item.phone))}>Abrir conversa</button> : "—"}</td></tr>)}
      </tbody></table>{!alerts.length && <Empty>Sem respostas negativas neste período e com estes filtros.</Empty>}</div>
    </section>
  </div>;
}

function Kpi({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <article className="management-kpi"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="management-empty">{children}</div>;
}
