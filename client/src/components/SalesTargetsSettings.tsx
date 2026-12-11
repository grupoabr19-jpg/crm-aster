import { useState } from "react";
import { Check, History, Target } from "lucide-react";
import { trpc } from "@/lib/trpc";
import "./sales-targets-settings.css";

type Scope = "general" | "sector" | "seller";

function monthNow() {
  return new Date().toISOString().slice(0, 7);
}

function money(value: number | string | null | undefined) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 }).format(Number(value ?? 0));
}

export default function SalesTargetsSettings() {
  const [month, setMonth] = useState(monthNow);
  const [scopeType, setScopeType] = useState<Scope>("general");
  const [scopeKey, setScopeKey] = useState("");
  const [amount, setAmount] = useState("");
  const utils = trpc.useUtils();
  const query = trpc.management.targets.useQuery({ month });
  const save = trpc.management.saveTarget.useMutation({
    onSuccess: async () => {
      setAmount("");
      await Promise.all([utils.management.targets.invalidate(), utils.management.dashboard.invalidate()]);
    },
  });
  const submit = () => {
    const normalizedAmount = amount.trim().includes(",")
      ? amount.trim().replace(/\./g, "").replace(",", ".")
      : amount.trim();
    const parsedAmount = Number(normalizedAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) return;
    save.mutate({ month, scopeType, scopeKey: scopeType === "general" ? undefined : scopeKey.trim(), amount: parsedAmount });
  };

  return <section className="sales-target-settings">
    <header><span>CONFIGURAÇÕES · COMERCIAL</span><h2>Metas Comerciais</h2><p>Defina metas mensais e consulte o histórico de alterações. Administradores e Supervisores podem editar.</p></header>
    <div className="sales-target-toolbar">
      <label>Mês de referência<input type="month" value={month} onChange={event => setMonth(event.target.value)}/></label>
      <form onSubmit={event => { event.preventDefault(); submit(); }}>
        <label>Tipo de meta<select value={scopeType} onChange={event => { setScopeType(event.target.value as Scope); setScopeKey(""); }}><option value="general">Geral</option><option value="sector">Setor comercial</option><option value="seller">Vendedor</option></select></label>
        {scopeType !== "general" && <label>{scopeType === "sector" ? "Setor" : "Vendedor"}<input required maxLength={160} value={scopeKey} onChange={event => setScopeKey(event.target.value)} placeholder={scopeType === "sector" ? "Ex.: Atacado" : "Nome do vendedor"}/></label>}
        <label>Valor da meta (R$)<input required inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} placeholder="0,00"/></label>
        <button type="submit" disabled={save.isPending || !month || !amount || (scopeType !== "general" && !scopeKey.trim())}><Check size={16}/>{save.isPending ? "Salvando…" : "Salvar meta"}</button>
      </form>
    </div>
    {save.error && <p className="sales-target-error" role="alert">{save.error.message}</p>}
    {query.isLoading ? <p className="sales-target-empty">Carregando metas…</p>
      : query.error ? <p className="sales-target-error" role="alert">{query.error.message}</p>
      : <div className="sales-target-columns">
        <section className="sales-target-panel"><h3><Target size={17}/>Metas do mês</h3><div className="sales-target-table-wrap"><table><thead><tr><th>Tipo</th><th>Escopo</th><th>Valor</th><th>Alterada por</th></tr></thead><tbody>{query.data?.targets.map(row=><tr key={row.id}><td>{row.scopeType === "general" ? "Geral" : row.scopeType === "sector" ? "Setor" : "Vendedor"}</td><td>{row.scopeKey || "Meta geral"}</td><td>{money(row.amount)}</td><td>{row.updatedBy || "—"}</td></tr>)}</tbody></table>{!query.data?.targets.length&&<p className="sales-target-empty">Nenhuma meta configurada para {month}.</p>}</div></section>
        <section className="sales-target-panel"><h3><History size={17}/>Histórico de alterações</h3><div className="sales-target-table-wrap"><table><thead><tr><th>Data</th><th>Meta</th><th>Anterior</th><th>Novo valor</th><th>Usuário</th></tr></thead><tbody>{query.data?.history.map(row=><tr key={row.id}><td>{new Date(row.createdAt).toLocaleString("pt-BR")}</td><td>{row.scopeType === "general" ? "Geral" : `${row.scopeType === "sector" ? "Setor" : "Vendedor"} · ${row.scopeKey}`}</td><td>{row.beforeAmount == null ? "—" : money(row.beforeAmount)}</td><td>{money(row.afterAmount)}</td><td>{row.changedBy}</td></tr>)}</tbody></table>{!query.data?.history.length&&<p className="sales-target-empty">Ainda não há alterações registradas.</p>}</div></section>
      </div>}
  </section>;
}
