import { trpc } from "@/lib/trpc";
import { useState } from "react";
import "../reports.css";

type View = "reports" | "campaigns" | "orders" | "followups";
type OrderStatus = "pending" | "invoiced" | "shipped" | "delivered" | "lost";

const statusLabels: Record<OrderStatus, string> = {
  pending: "Pendente", invoiced: "Faturado", shipped: "Enviado", delivered: "Entregue", lost: "Cancelado",
};

export default function Operations() {
  const [view, setView] = useState<View>("reports");
  const tabs: Array<[View, string]> = [["reports", "Relatórios"], ["campaigns", "Campanhas"], ["orders", "Pedidos / Pós-venda"], ["followups", "Follow-ups"]];
  return <section className="service-content operations-view">
    <div className="service-tabs">{tabs.map(([value, label]) => <button key={value} className={view === value ? "active" : ""} onClick={() => setView(value)}>{label}</button>)}</div>
    {view === "reports" && <Reports />}{view === "campaigns" && <Campaigns />}{view === "orders" && <Orders />}{view === "followups" && <Followups />}
  </section>;
}

function Reports() {
  const [days, setDays] = useState<"7" | "30" | "90" | "365">("30");
  const query = trpc.operations.detailedReports.useQuery({ days }, { refetchInterval: 30_000 });
  const report = query.data;
  const summary = report?.summary as any;
  const values: Array<[string, string | number | null | undefined]> = [
    ["Conversas abertas", summary?.open_conversations], ["Aguardando", summary?.waiting_conversations], ["Finalizadas", summary?.closed_conversations],
    ["1ª resposta média", `${Number(summary?.first_response_minutes || 0).toLocaleString("pt-BR")} min`], ["Atendimento médio", `${Number(summary?.handling_minutes || 0).toLocaleString("pt-BR")} min`],
    ["Clientes ativos", summary?.active_contacts], ["Clientes inativos", summary?.inactive_contacts], ["Reativados", summary?.reactivated_contacts],
    ["Cotações abertas", summary?.open_quotes], ["Cotações ganhas", summary?.won_quotes], ["Cotações perdidas", summary?.lost_quotes],
    ["Visitas realizadas", summary?.completed_visits], ["Rotas concluídas", summary?.completed_routes], ["Novos prospects", summary?.new_prospects],
    ["Receita entregue", money(summary?.delivered_revenue)],
  ];
  return <div className="reports-dashboard">
    <div className="report-toolbar"><div>{(["7", "30", "90", "365"] as const).map(value => <button className={days === value ? "active" : ""} key={value} onClick={() => setDays(value)}>{value === "365" ? "1 ano" : `${value} dias`}</button>)}</div><button className="service-secondary" onClick={() => report && exportReport(report)}>Exportar CSV</button></div>
    <div className="report-metrics">{values.map(([label, value]) => <article className="contact-card" key={label}><small>{label}</small><strong>{value ?? "—"}</strong></article>)}</div>
    {query.isLoading && <p className="service-muted">Carregando relatórios...</p>}
    {query.error && <p className="chat-error">{query.error.message}</p>}
    {report && <div className="report-sections">
      <ReportTable title="Desempenho por vendedor" rows={report.sellers as any[]} columns={[["seller", "Vendedor"], ["opportunities", "Oportunidades"], ["won", "Ganhas"], ["orders", "Pedidos"], ["conversion", "Conversão %"]]} />
      <ReportTable title="Desempenho por departamento" rows={report.departments as any[]} columns={[["department", "Departamento"], ["conversations", "Conversas"], ["closed", "Finalizadas"], ["first_response_minutes", "1ª resposta (min)"], ["handling_minutes", "Atendimento (min)"]]} />
      <ReportTable title="Conversão por etapa" rows={report.funnel as any[]} columns={[["stage", "Etapa"], ["opportunities", "Oportunidades"], ["expected_value", "Valor previsto", "money"]]} />
      <ReportTable title="Faturamento por cliente" rows={report.customers as any[]} columns={[["customer", "Cliente"], ["cnpj", "CNPJ"], ["orders", "Pedidos"], ["revenue", "Faturamento", "money"]]} />
      <ReportTable title="Faturamento por produto" rows={report.products as any[]} columns={[["product", "Produto"], ["orders", "Pedidos"], ["customers", "Clientes"], ["revenue", "Faturamento", "money"]]} />
      <ReportTable title="Oportunidades por CNAE" rows={report.cnaes as any[]} columns={[["cnae", "CNAE"], ["description", "Descrição"], ["contacts", "Clientes"], ["opportunities", "Oportunidades"], ["won", "Ganhas"]]} />
    </div>}
  </div>;
}

type ReportColumn = [string, string, "money"?];
function ReportTable({ title, rows, columns }: { title: string; rows: any[]; columns: ReportColumn[] }) {
  return <section className="report-block"><h3>{title}</h3><div className="report-table-scroll"><table><thead><tr>{columns.map(column => <th key={column[0]}>{column[1]}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={row.id || `${title}-${index}`}>{columns.map(column => <td key={column[0]}>{column[2] === "money" ? money(row[column[0]]) : row[column[0]] ?? "—"}</td>)}</tr>)}{!rows.length && <tr><td colSpan={columns.length}>Sem dados no período.</td></tr>}</tbody></table></div></section>;
}

function money(value: unknown) { return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function exportReport(report: any) {
  const sections = [["vendedores", report.sellers], ["departamentos", report.departments], ["funil", report.funnel], ["clientes", report.customers], ["produtos", report.products], ["cnaes", report.cnaes]] as const;
  const rows: string[] = [];
  for (const [name, data] of sections) { rows.push(name.toUpperCase()); if (data?.length) { const keys = Object.keys(data[0]); rows.push(keys.join(";")); for (const item of data) rows.push(keys.map(key => `"${String(item[key] ?? "").replaceAll('"', '""')}"`).join(";")); } rows.push(""); }
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.join("\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `relatorio-crm-${report.days}-dias.csv`; link.click(); URL.revokeObjectURL(url);
}

function Campaigns() {
  const isAdmin = trpc.auth.me.useQuery().data?.role === "admin";
  const query = trpc.operations.campaigns.useQuery();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("Olá, {nome}! Sentimos sua falta. Podemos preparar uma nova cotação para você?");
  const create = trpc.operations.createCampaign.useMutation({ onSuccess: () => { setName(""); void query.refetch(); } });
  const update = trpc.operations.updateCampaignStatus.useMutation({ onSuccess: () => void query.refetch() });
  const dispatch = trpc.operations.dispatchCampaign.useMutation({
    onSuccess: result => { window.alert(`Concluído: ${result.sent} enviados, ${result.failed} falhas e ${result.skipped} ignorados.`); void query.refetch(); },
    onError: error => window.alert(error.message),
  });
  return <div className="operations-section">
    <div className="contact-toolbar operations-form">
      <input value={name} onChange={event => setName(event.target.value)} placeholder="Nome da campanha de reativação" />
      <input value={message} onChange={event => setMessage(event.target.value)} placeholder="Mensagem; use {nome} para personalizar" />
      <button className="service-primary" disabled={name.trim().length < 2 || !message.trim() || create.isPending} onClick={() => create.mutate({ name: name.trim(), message: message.trim() })}>Criar campanha</button>
    </div>
    <p className="service-muted">Os disparos usam somente a fila de reativação e não repetem uma mensagem já enviada pela mesma campanha.</p>
    <div className="contact-grid">{query.data?.map((campaign: any) => <article className="contact-card" key={campaign.id}>
      <strong>{campaign.name}</strong><span>{campaign.message}</span><small>Status: {campaign.status}</small>
      <div className="operations-actions">
        <button className="service-secondary" disabled={update.isPending || campaign.status === "completed"} onClick={() => update.mutate({ id: campaign.id, status: campaign.status === "draft" ? "scheduled" : "paused" })}>{campaign.status === "draft" ? "Agendar" : "Pausar"}</button>
        <button className="service-primary" disabled={!isAdmin || dispatch.isPending || campaign.status === "completed"} onClick={() => window.confirm("Disparar para até 500 contatos da fila de reativação?") && dispatch.mutate({ id: campaign.id })}>Disparar agora</button>
      </div>
    </article>)}</div>
  </div>;
}

function Orders() {
  const query = trpc.commercial.orders.useQuery({});
  const update = trpc.commercial.updateOrderStatus.useMutation({ onSuccess: () => void query.refetch(), onError: error => window.alert(error.message) });
  return <div className="contact-grid">{query.data?.map((order: any) => <OrderCard key={order.id} order={order} pending={update.isPending} onUpdate={input => update.mutate(input)} />)}{!query.data?.length && <p className="service-muted">Nenhum pedido cadastrado.</p>}</div>;
}

function OrderCard({ order, pending, onUpdate }: { order: any; pending: boolean; onUpdate: (input: any) => void }) {
  const status = order.status as OrderStatus;
  const [invoiceNumber, setInvoiceNumber] = useState(order.invoice_number || "");
  const [tracking, setTracking] = useState(order.shipment_tracking || "");
  const [expectedDelivery, setExpectedDelivery] = useState(order.expected_delivery?.slice(0, 10) || "");
  const [deliveryNotes, setDeliveryNotes] = useState(order.delivery_notes || "");
  const advance = () => {
    if (status === "pending") onUpdate({ id: order.id, status: "invoiced", invoiceNumber: invoiceNumber.trim(), note: "Pedido faturado no CRM" });
    if (status === "invoiced") onUpdate({ id: order.id, status: "shipped", shipmentTracking: tracking.trim() || undefined, expectedDelivery: expectedDelivery || undefined, note: "Pedido enviado" });
    if (status === "shipped") onUpdate({ id: order.id, status: "delivered", deliveryNotes: deliveryNotes.trim() || undefined, note: "Entrega confirmada" });
  };
  const nextLabel = status === "pending" ? "Registrar faturamento" : status === "invoiced" ? "Registrar envio" : "Confirmar entrega";
  return <article className="contact-card order-card">
    <strong>{order.external_number || order.id.slice(0, 8)} · {order.customer_name || "Cliente não vinculado"}</strong>
    <span>R$ {Number(order.total || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
    <small>Status: {statusLabels[status] || status} {order.seller_name ? `· ${order.seller_name}` : ""}</small>
    {status === "pending" && <input value={invoiceNumber} onChange={event => setInvoiceNumber(event.target.value)} placeholder="Número da nota fiscal (obrigatório)" />}
    {status === "invoiced" && <><input value={tracking} onChange={event => setTracking(event.target.value)} placeholder="Código/rastreio da entrega" /><label>Previsão de entrega<input type="date" value={expectedDelivery} onChange={event => setExpectedDelivery(event.target.value)} /></label></>}
    {status === "shipped" && <textarea value={deliveryNotes} onChange={event => setDeliveryNotes(event.target.value)} placeholder="Observações da entrega" />}
    {!["delivered", "lost"].includes(status) && <div className="operations-actions"><button className="service-primary" disabled={pending || (status === "pending" && !invoiceNumber.trim())} onClick={advance}>{nextLabel}</button><button className="service-secondary" disabled={pending} onClick={() => window.confirm("Cancelar este pedido?") && onUpdate({ id: order.id, status: "lost", note: "Pedido cancelado" })}>Cancelar</button></div>}
  </article>;
}

function Followups() {
  const query = trpc.operations.followups.useQuery({ status: "pending" });
  const run = trpc.operations.runReactivation.useMutation({ onSuccess: result => { window.alert(`${result.queued} contatos incluídos na fila.`); void query.refetch(); }, onError: error => window.alert(error.message) });
  const dispatch = trpc.operations.dispatchFollowup.useMutation({ onSuccess: () => void query.refetch(), onError: error => window.alert(error.message) });
  const complete = trpc.operations.completeFollowup.useMutation({ onSuccess: () => { window.alert("Resposta registrada. Para acompanhar no funil, crie um card pela conversa ou pela aba Funil."); void query.refetch(); }, onError: error => window.alert(error.message) });
  const answer = (id: string, positive: boolean) => { const response = window.prompt(positive ? "Registre o interesse do cliente:" : "Registre o motivo da recusa:"); if (response?.trim()) complete.mutate({ id, response: response.trim(), positive }); };
  return <div className="operations-section">
    <div className="contact-toolbar"><button className="service-primary" onClick={() => run.mutate({ days: 60 })} disabled={run.isPending}>Atualizar fila de 60 dias</button><span className="service-muted">Clientes sem compra há 60 dias entram na fila; clientes ainda ativos ficam protegidos.</span></div>
    <div className="contact-grid">{query.data?.map((item: any) => <article className="contact-card" key={item.id}>
      <strong>{item.display_name}</strong><span>{item.phone || "Sem telefone"}</span><small>{item.message || item.notes}</small><small>Agendado: {new Date(item.due_at).toLocaleString("pt-BR")}</small>
      <div className="operations-actions"><button className="service-primary" disabled={dispatch.isPending || !!item.sent_at || !item.phone} onClick={() => dispatch.mutate({ id: item.id })}>{item.sent_at ? "WhatsApp enviado" : "Enviar WhatsApp"}</button><button className="service-secondary" disabled={complete.isPending} onClick={() => answer(item.id, true)}>Gerou interesse</button><button className="service-secondary" disabled={complete.isPending} onClick={() => answer(item.id, false)}>Sem interesse</button></div>
    </article>)}{!query.data?.length && <p className="service-muted">Nenhum follow-up pendente.</p>}</div>
  </div>;
}
