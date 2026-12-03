import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { pendingImport, type PendingImport } from "@/lib/importResume";
import { fieldAliases, mappingErrors, type ImportField, type ImportMode, type SheetPreview, type ImportRecord } from "../../../shared/spreadsheet";
import "../spreadsheet-import.css";

const labels = { processed: "Linhas processadas", created: "Novos clientes", updated: "Atualizados", unchanged: "Inalterados", rejected: "Rejeitados", byCode: "Encontrados por identificador", byName: "Encontrados pelo nome", unmatched: "Sem correspondência", ordersValidated: "Pedidos validados (linhas)", conflicts: "Divergências", protected: "Clientes protegidos", responses: "Respostas importadas", reactivated: "Reativados" };
const modeLabels: Record<ImportMode, string> = { base: "Base principal / Clientes inativos", billing: "Gestão da Produção — Faturamento", margin: "Enriquecimento de margem", form: "Respostas de formulário" };
const modeFields: Record<ImportMode, ImportField[]> = {
  base: ["code", "name", "cnpj", "region", "seller", "phone", "whatsapp", "email", "city", "state", "lastPurchase", "amount", "creditLimit", "inactiveDays", "inactiveBand", "segment", "sellerType", "postalCode", "address"],
  billing: ["code", "name", "region", "seller", "phone", "whatsapp", "lastPurchase", "amount", "city", "state", "inactiveDays", "inactiveBand", "order", "orderDate", "weight", "item", "invoice", "quantity", "channel"],
  margin: ["code", "name", "city", "state", "region", "seller", "marginPercent", "marginAmount"],
  form: ["code", "name", "operator", "startedAt", "completedAt", "interruption", "rating", "occurrence", "failureNature", "failureDepartment", "attachments", "needsReturn", "returnProbability", "outcome", "potentialAmount", "potentialWeight", "notes"],
};
const fieldLabels: Partial<Record<ImportField, string>> = {
  code: "Código do Cliente", name: "Razão Social / Nome", region: "Região / Território", seller: "Vendedor Carteira",
  phone: "Telefone Fixo / PABX", whatsapp: "WhatsApp / Celular", lastPurchase: "Último Faturamento / Data",
  amount: "Valor R$ / Faturamento / Limite", city: "Cidade", state: "Estado / UF",
  inactiveDays: "Dias Sem Faturar (Recência)", inactiveBand: "Faixa de Inatividade", order: "Número do Pedido (Reconciliação)",
};
const message = (error: unknown) => error instanceof Error ? error.message : "Não foi possível concluir a operação.";
export default function SpreadsheetInspector() {
  const { user } = useAuth();
  const userKey = String(user?.id ?? "");
  const utils = trpc.useUtils();
  const start = trpc.crm.startSpreadsheetImport.useMutation();
  const send = trpc.crm.importSpreadsheetChunk.useMutation();
  const territorySync = trpc.crm.syncCommercialTerritories.useMutation();
  const history = trpc.crm.spreadsheetImportHistory.useQuery();
  const [reportId, setReportId] = useState("");
  const report = trpc.crm.spreadsheetImportReport.useQuery({ id: reportId }, { enabled: !!reportId });
  const worker = useRef<Worker | null>(null);
  const prepareResult = useRef<{ resolve: (rows: ImportRecord[]) => void; reject: (error: Error) => void } | null>(null);
  const mounted = useRef(true);
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<SheetPreview[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [territoryStatus, setTerritoryStatus] = useState("");
  const [mode, setMode] = useState<ImportMode>("base");
  const [mapping, setMapping] = useState<Partial<Record<ImportField, number>>>({});
  const [fullBase, setFullBase] = useState(false);
  const [threshold, setThreshold] = useState("");
  const [boost, setBoost] = useState(10);
  const [pending, setPending] = useState<PendingImport>();
  const [failed, setFailed] = useState<{ index: number; error: string }[]>([]);
  const [progress, setProgress] = useState({ completed: 0, total: 0, index: 0, from: 0, to: 0, rows: 0, totalRows: 0 });
  const sheet = sheets.find(item => item.name === selected);
  const locked = running || busy;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; worker.current?.terminate(); prepareResult.current?.reject(new Error("Leitura interrompida.")); };
  }, []);
  useEffect(() => {
    if (!userKey) return;
    let active = true;
    pendingImport("read", userKey).then(value => { if (active) { setPending(value); if (value) setReportId(value.config.id); } }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [userKey]);
  const select = (item: SheetPreview) => { setSelected(item.name); setMode(item.mode); setMapping(item.mapping); };
  const read = (file?: File) => {
    if (!file || locked || pending) return;
    worker.current?.terminate();
    setSheets([]); setSelected(""); setError(""); setFileName(file.name); setFailed([]);
    if (!/\.(xlsx|xls|csv|tsv|txt)$/i.test(file.name)) { setError("Selecione uma planilha Excel ou um arquivo de texto delimitado."); return; }
    if (file.size > 100_000_000) { setError("O arquivo excede 100 MB. Divida a planilha."); return; }
    setBusy(true);
    const current = new Worker(new URL("../workers/spreadsheet.worker.ts", import.meta.url), { type: "module" });
    worker.current = current;
    current.onmessage = (event: MessageEvent<{ sheets?: SheetPreview[]; records?: ImportRecord[]; error?: string }>) => {
      if (event.data.records) { prepareResult.current?.resolve(event.data.records); prepareResult.current = null; return; }
      if (event.data.error && prepareResult.current) { prepareResult.current.reject(new Error(event.data.error)); prepareResult.current = null; return; }
      setBusy(false);
      if (event.data.error) { setError(event.data.error); return; }
      setError("");
      const incoming = event.data.sheets ?? [];
      setSheets(previous => incoming.length === 1 && previous.length > 1 ? previous.map(item => item.name === incoming[0].name ? incoming[0] : item) : incoming);
      const best = [...incoming].sort((a, b) => b.score - a.score)[0];
      if (best) select(best); else setError("O arquivo não possui abas legíveis.");
    };
    current.onerror = () => {
      const error = new Error("Leitura interrompida. Selecione novamente o arquivo.");
      prepareResult.current?.reject(error); prepareResult.current = null;
      setBusy(false); setError(error.message);
    };
    current.postMessage({ file });
  };
  const execute = async (job: PendingImport) => {
    setRunning(true); setError(""); setFailed([]); setReportId(job.config.id);
    try {
      await start.mutateAsync(job.config);
      const prior = await utils.crm.spreadsheetImportReport.fetch({ id: job.config.id });
      const completed = new Set(prior.completed);
      const total = Math.ceil(job.rows.length / 2000);
      let completedRows = prior.counts.processed;
      setProgress({ completed: completed.size, total, index: 0, from: 0, to: 0, rows: completedRows, totalRows: job.rows.length });
      const failures: { index: number; error: string }[] = [];
      for (let index = 0; index < total; index++) {
        if (!mounted.current) break;
        if (completed.has(index)) continue;
        const rows = job.rows.slice(index * 2000, (index + 1) * 2000);
        setProgress({ completed: completed.size, total, index: index + 1, from: rows[0].rowNumber, to: rows[rows.length - 1].rowNumber, rows: completedRows, totalRows: job.rows.length });
        try {
          await send.mutateAsync({ runId: job.config.id, index, rows });
          completed.add(index); completedRows += rows.length;
        } catch (error) { failures.push({ index, error: message(error) }); setFailed([...failures]); }
        setProgress(previous => ({ ...previous, completed: completed.size, rows: completedRows }));
      }
      await Promise.all([utils.crm.spreadsheetImportReport.invalidate({ id: job.config.id }), history.refetch(), utils.crm.contacts.invalidate(), utils.radar.overview.invalidate()]);
      if (completed.size === total) { await pendingImport("clear", userKey); setPending(undefined); }
    } catch (error) { setError(message(error)); }
    finally { if (mounted.current) setRunning(false); }
  };
  const begin = async () => {
    if (!sheet || !worker.current || locked || pending || errors.length) return;
    setRunning(true); setError("");
    try {
      const rows = await new Promise<ImportRecord[]>((resolve, reject) => {
        prepareResult.current = { resolve, reject };
        worker.current!.postMessage({ prepare: true, sheet: selected, headerRow: sheet.headerRow, mapping });
      });
      const job: PendingImport = { config: { id: crypto.randomUUID(), fileName, sheet: selected, mode, totalRows: rows.length, mapping, headerRow: sheet.headerRow, fullBase,
        marginThreshold: threshold === "" ? null : Number(threshold), marginBoost: boost }, rows };
      await pendingImport("write", userKey, job);
      setPending(job);
      await execute(job);
    } catch (error) { setError(message(error)); setRunning(false); }
  };
  const errors = sheet ? mappingErrors(mode, mapping) : [];
  if (threshold !== "" && (!Number.isFinite(Number(threshold)) || Number(threshold) < -100 || Number(threshold) > 100)) errors.push("O limite de margem deve estar entre -100 e 100%.");
  const primaryFields = modeFields[mode];
  const additionalFields = (Object.keys(fieldAliases) as ImportField[]).filter(field => !primaryFields.includes(field));
  const mappedCount = Object.values(mapping).filter(value => value !== undefined).length;
  const renderField = (field: ImportField) => <label className="import-mapping-field" key={field}>
    <span>{fieldLabels[field] ?? fieldAliases[field][0]} {field === "code" && <small>{mode === "base" || mode === "form" ? "Obrigatório" : "Opcional"}</small>}{field === "name" && <small>{mapping.code === undefined ? "Chave de match" : "Identificação"}</small>}</span>
    <select value={mapping[field] ?? ""} onChange={event => setMapping(previous => {
      const next = { ...previous };
      if (event.target.value === "") delete next[field]; else next[field] = Number(event.target.value);
      return next;
    })}>
      <option value="">(Nenhum / Deixar vazio)</option>
      {sheet?.headers.map((header, index) => <option key={index} value={index}>{header}</option>)}
    </select>
  </label>;
  const exportReport = () => {
    if (!report.data) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report.data, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `importacao-${reportId}.json`; anchor.click(); URL.revokeObjectURL(url);
  };
  return <section className="import-workspace" aria-label="Importação e mapeamento">
    <header className="import-heading"><div><span className="service-kicker">ATUALIZAÇÃO DA BASE ÚNICA</span><h3>Importação de planilhas</h3><p>Confira a estrutura e importe em lotes de até 2.000 linhas.</p></div><div>
      <button type="button" className="service-secondary" disabled={locked || territorySync.isPending} onClick={async () => {
        setTerritoryStatus(""); setError("");
        try {
          const result = await territorySync.mutateAsync();
          setTerritoryStatus(`${result.currentRetailCities} cidades de varejo · ${result.retailContacts.toLocaleString("pt-BR")} clientes no varejo · ${result.wholesaleContacts.toLocaleString("pt-BR")} no atacado`);
          await utils.invalidate();
        } catch (failure) { setError(message(failure)); }
      }}>{territorySync.isPending ? "Atualizando territórios..." : "Atualizar territórios da planilha de rotas"}</button>
      {territoryStatus && <small>{territoryStatus}</small>}
    </div></header>
    {pending && <aside className="import-pending" role="status"><div><strong>Importação pendente</strong><p>{pending.config.fileName}. Os lotes concluídos estão preservados.</p></div><div>
      <button type="button" className="service-primary" disabled={locked} onClick={() => void execute(pending)}>Retomar somente lotes pendentes</button>
      <button type="button" className="service-secondary" disabled={locked} onClick={async () => {
        if (!window.confirm("Descartar os lotes ainda não enviados deste navegador? Os registros já gravados serão mantidos.")) return;
        try { await pendingImport("clear", userKey); setPending(undefined); setFailed([]); } catch (error) { setError(message(error)); }
      }}>Descartar pendência</button></div></aside>}
    <fieldset className="import-fieldset" disabled={locked || !!pending}>
      <div className="import-upload" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); read(event.dataTransfer.files[0]); }}>
        <div><strong>{fileName || "Selecione ou arraste uma planilha"}</strong><small>Excel, CSV, TSV ou TXT · até 100 MB</small></div>
        <label className="service-secondary">Escolher arquivo<input hidden type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" onChange={event => read(event.target.files?.[0])} /></label>
      </div>
      {sheet && <>
        <div className="import-source-grid">
          <label>Aba <select value={selected} onChange={event => { const next = sheets.find(item => item.name === event.target.value); if (next) select(next); }}>
            {sheets.map(item => <option key={item.name} value={item.name}>{item.name} · {item.rows.toLocaleString("pt-BR")} linhas · {item.kind === "table" ? "tabela" : item.kind === "summary" ? "resumo" : "auxiliar"}</option>)}
          </select></label>
          <label>Linha do cabeçalho <input type="number" min={1} max={1000} value={sheet.headerRow + 1} onChange={event => {
            const value = Number(event.target.value); if (!Number.isInteger(value) || value < 1 || value > 1000) return;
            setBusy(true); worker.current?.postMessage({ sheet: selected, headerRow: value - 1 });
          }} /></label>
          <label>Tipo de importação <select value={mode} onChange={event => setMode(event.target.value as ImportMode)}>
            <option value="base">Base principal / clientes inativos</option><option value="billing">Faturamento e reconciliação</option><option value="margin">Enriquecimento de margem</option><option value="form">Respostas de formulário</option>
          </select></label>
        </div>
        {mode === "base" && <label className="import-check"><input type="checkbox" checked={fullBase} onChange={event => setFullBase(event.target.checked)} /> Base completa; clientes ausentes serão preservados.</label>}
        {mode === "margin" && <div className="import-source-grid import-margin-options"><label>Aumentar prioridade acima de margem (%) — opcional <input type="number" min={-100} max={100} value={threshold} onChange={event => setThreshold(event.target.value)} /></label>
          <label>Pontos adicionais <input type="number" min={0} max={100} value={boost} onChange={event => setBoost(Math.max(0, Math.min(100, Number(event.target.value))))} /></label></div>}
        <section className="import-block import-mapping-block">
          <header><div><strong>Mapeamento de colunas detectadas ({sheet.headers.length} encontradas)</strong><span>✓ Layout compatível: {modeLabels[mode]}</span></div><small>{mode === "base" ? "Código e nome são obrigatórios." : mode === "form" ? "Código é obrigatório." : "Código ou nome com localização identifica o cliente."}</small></header>
          <div className="import-mapping-grid">{primaryFields.map(renderField)}</div>
          <details className="import-extra-fields"><summary>Campos adicionais ({additionalFields.length})</summary><div className="import-mapping-grid">{additionalFields.map(renderField)}</div></details>
        </section>
        {!!errors.length && <div className="import-errors">{errors.map(text => <p role="alert" key={text}>{text}</p>)}</div>}
        <section className="import-block import-preview-block">
          <header><div><strong>Prévia das primeiras linhas carregadas</strong><span>{sheet.rows.toLocaleString("pt-BR")} linhas · {mappedCount} campos associados</span></div></header>
          <div className="import-preview-scroll"><table><thead><tr><th>#</th>{sheet.headers.map((header, index) => <th scope="col" key={index}>{header}</th>)}</tr></thead>
            <tbody>{sheet.sample.map((row, index) => <tr key={index}><td>{index + 1}</td>{sheet.headers.map((_, column) => <td title={String(row[column] ?? "")} key={column}>{String(row[column] ?? "")}</td>)}</tr>)}</tbody></table></div>
        </section>
        {!sheet.rows && <p role="alert">A aba não contém linhas de dados.</p>}
        <footer className="import-submit"><span>{sheet.rows.toLocaleString("pt-BR")} linhas prontas para processamento</span><button type="button" className="service-primary" disabled={!!errors.length || !sheet.rows || !userKey} onClick={() => void begin()}>Importar planilha</button></footer>
      </>}
    </fieldset>
    {busy && <p role="status">Lendo a planilha em segundo plano…</p>}
    {running && !progress.total && <p role="status">Preparando os lotes…</p>}
    {error && <p role="alert">{error}</p>}
    {progress.total > 0 && <section className="import-block import-progress" role="status"><progress max={progress.totalRows} value={progress.rows} />
      <p>{Math.round(progress.rows / progress.totalRows * 100)}% · {progress.rows.toLocaleString("pt-BR")} de {progress.totalRows.toLocaleString("pt-BR")} linhas gravadas/processadas · {progress.completed}/{progress.total} lotes concluídos.</p>
      {running && <p>Lote {progress.index}/{progress.total} · linhas {progress.from} a {progress.to} da planilha.</p>}
    </section>}
    {!!failed.length && <section role="alert"><h3>{failed.length} lotes com falha</h3>{failed.map(item => <p key={item.index}>Lote {item.index + 1}: {item.error}</p>)}</section>}
    {report.error && <p role="alert">{report.error.message}</p>}
    {report.data && <details className="import-block import-result" open><summary>Resultado da importação</summary>
      <p>{report.data.status === "completed" ? "Processamento concluído" : "Processamento pendente"} · {report.data.completed.length} lotes concluídos · {report.data.total_chunks - report.data.completed.length} pendentes.</p>
      <dl className="import-result-grid">{Object.entries(labels).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{report.data.counts[key as keyof typeof labels]}</dd></div>)}</dl>
      <button type="button" className="service-secondary" onClick={exportReport}>Baixar relatório completo</button>
      <details><summary>Erros, divergências e avisos ({report.data.issues.length})</summary><ul>{report.data.issues.slice(0, 200).map((issue, index) => <li key={index}>Linha {issue.row} · {issue.message}</li>)}</ul>
        {report.data.issues.length > 200 && <p>Exibindo os primeiros 200 registros. Baixe o relatório completo para consultar todos.</p>}
      </details>
    </details>}
    <details className="import-block import-history"><summary>Histórico de importações ({history.data?.length ?? 0})</summary>
      {history.error && <p role="alert">{history.error.message}</p>}
      {history.data?.length === 0 && <p>Nenhuma importação registrada.</p>}
      <ul>{history.data?.map(item => <li key={item.id}><button type="button" disabled={running} onClick={() => setReportId(item.id)}>{item.file_name}</button><span>{new Date(item.created_at).toLocaleString("pt-BR")} · {item.actor}</span><b>{item.completed_chunks}/{item.total_chunks} lotes · {item.status === "completed" ? "Concluída" : "Pendente"}</b></li>)}</ul>
    </details>
  </section>;
}
