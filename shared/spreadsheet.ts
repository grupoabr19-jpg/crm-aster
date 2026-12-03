export const fieldAliases = {
  code: ["Código do cliente", "Cód. Cliente", "Código cliente", "Cod cliente"],
  name: ["Nome / Razão Social", "Nome do Cliente", "Cliente", "Razão social", "Nome"],
  cnpj: ["CNPJ"], postalCode: ["CEP"], address: ["Endereço"],
  phone: ["Telefone", "Celular"], whatsapp: ["WhatsApp"], email: ["E-mail", "Email"],
  city: ["Cidade", "Município"], state: ["Estado", "UF"], region: ["Região"],
  seller: ["Vendedor", "Responsável comercial"], segment: ["Segmento"],
  lastPurchase: ["Data da última compra", "Última compra", "Data Nota Fiscal"],
  amount: ["Valor da última compra", "Faturamento", "Fat R$", "Valor faturado"],
  weight: ["Peso NF", "Peso faturado", "Peso", "Tonelagem"],
  historicalAmount: ["Valor histórico"], purchases: ["Quantidade de compras", "Frequência de compras"],
  order: ["Número do pedido", "Pedido"], inactiveDays: ["Dias sem faturar", "Menor dias última venda"],
  inactiveBand: ["Faixa de inatividade", "Faixa última compra"], channel: ["Canal"],
  marginPercent: ["Margem percentual", "Margem %"], marginAmount: ["Margem em reais", "Margem R$"],
  sellerType: ["Tipo de vendedor"],
  creditLimit: ["Limite de Crédito"], orderDate: ["Data Entrada Pedido", "Data do pedido"],
  item: ["Item do PA", "Código do item", "Item"], invoice: ["NF", "Nota fiscal"],
  quantity: ["Qtd Pedido", "Quantidade"],
  operator: ["Operador responsável", "Operador"], startedAt: ["Início do atendimento", "Início"],
  completedAt: ["Conclusão do atendimento", "Conclusão"], interruption: ["Motivo de interrupção"],
  rating: ["Avaliação"], occurrence: ["Ocorrência de erro"], failureNature: ["Natureza da falha"],
  failureDepartment: ["Setor da falha"], attachments: ["Anexos"], needsReturn: ["Necessidade de retorno"],
  returnProbability: ["Probabilidade de retomada"], outcome: ["Desfecho"],
  potentialAmount: ["Valor potencial"], potentialWeight: ["Peso potencial"], notes: ["Observações"],
} as const;
export type ImportField = keyof typeof fieldAliases;
export type ImportMode = "base" | "billing" | "margin" | "form";
export type Cell = string | number | boolean | null;
export type SheetPreview = {
  name: string; headerRow: number; headers: string[]; rows: number;
  sample: Cell[][]; kind: "table" | "summary" | "auxiliary";
  mapping: Partial<Record<ImportField, number>>; mode: ImportMode; score: number;
};
export const normalizeHeader = (value: unknown) => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const stateCodes: Record<string, string> = {
  acre: "AC", alagoas: "AL", amapa: "AP", amazonas: "AM", bahia: "BA", ceara: "CE",
  distritofederal: "DF", espiritosanto: "ES", goias: "GO", maranhao: "MA", matogrosso: "MT",
  matogrossodosul: "MS", minasgerais: "MG", para: "PA", paraiba: "PB", parana: "PR",
  pernambuco: "PE", piaui: "PI", riodejaneiro: "RJ", riograndedonorte: "RN",
  riograndedosul: "RS", rondonia: "RO", roraima: "RR", santacatarina: "SC",
  saopaulo: "SP", sergipe: "SE", tocantins: "TO",
};
export function normalizeState(value: unknown) {
  const raw = String(value ?? "").trim();
  if (/^[a-z]{2}$/i.test(raw)) return raw.toUpperCase();
  const key = normalizeHeader(raw);
  if (stateCodes[key]) return stateCodes[key];
  const suffix = /(?:^|[^a-z])([a-z]{2})$/i.exec(raw)?.[1]?.toUpperCase();
  return suffix && Object.values(stateCodes).includes(suffix) ? suffix : raw.toUpperCase();
}

export function suggestMapping(headers: string[]) {
  const mapping: Partial<Record<ImportField, number>> = {};
  for (const field of Object.keys(fieldAliases) as ImportField[]) {
    const aliases = fieldAliases[field].map(normalizeHeader);
    const index = aliases.map(alias => headers.findIndex(header => normalizeHeader(header) === alias)).find(index => index >= 0) ?? -1;
    if (index >= 0) mapping[field] = index;
  }
  return mapping;
}

export function numericValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let text = String(value ?? "").trim().replace(/R\$|\$|€|%|\s/g, "");
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text);
  if (negative) text = text.slice(1, -1);
  if (!/^[+-]?[\d.,]+$/.test(text)) return null;
  if (text.includes(",") && text.includes(".")) {
    const decimal = text.lastIndexOf(",") > text.lastIndexOf(".") ? "," : ".";
    text = text.replace(decimal === "," ? /\./g : /,/g, "").replace(",", ".");
  } else if (text.includes(",")) text = text.replace(",", ".");
  const number = Number(text);
  return Number.isFinite(number) ? number * (negative ? -1 : 1) : null;
}

export function dateValue(value: unknown, today = new Date()): string | null {
  let year: number, month: number, day: number;
  if (typeof value === "number") {
    const serial = Math.floor(value);
    if (!Number.isFinite(value) || serial < 1 || serial === 60 || serial > 2_958_465) return null;
    const parsed = new Date(Date.UTC(1899, 11, 31) + (serial - (serial > 60 ? 1 : 0)) * 86_400_000);
    year = parsed.getUTCFullYear(); month = parsed.getUTCMonth() + 1; day = parsed.getUTCDate();
  } else {
    const text = String(value ?? "").trim();
    const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (br) [, day, month, year] = br.map(Number);
    else if (iso) [, year, month, day] = iso.map(Number);
    else return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date > today) return null;
  return date.toISOString().slice(0, 10);
}

export function inspectSheet(name: string, matrix: Cell[][], forcedHeader?: number): SheetPreview {
  if (forcedHeader !== undefined && (!Number.isInteger(forcedHeader) || forcedHeader < 0 || forcedHeader >= matrix.length)) {
    throw new Error("A linha escolhida para o cabeçalho não existe nesta aba.");
  }
  let headerRow = forcedHeader ?? 0;
  if (forcedHeader === undefined) {
    let best = -Infinity;
    matrix.slice(0, 50).forEach((row, index) => {
      const populated = row.filter(cell => cell !== null && String(cell).trim());
      const known = Object.keys(suggestMapping(row.map(cell => String(cell ?? "")))).length;
      const text = populated.filter(cell => typeof cell === "string" && /[a-zà-ú]/i.test(cell)).length;
      const score = known * 20 + text - (populated.length - text) * 2;
      if (score > best) { best = score; headerRow = index; }
    });
  }
  const seen = new Map<string, number>();
  const used = new Set<string>();
  const width = Math.max(0, ...matrix.slice(headerRow, headerRow + 20).map(row => row.length));
  const headers = Array.from({ length: width }, (_, index) => {
    const base = String(matrix[headerRow]?.[index] ?? "").trim() || `Coluna ${index + 1}`;
    const key = normalizeHeader(base);
    let count = (seen.get(key) ?? 0) + 1;
    let label = count === 1 ? base : `${base} (${count})`;
    while (used.has(normalizeHeader(label))) {
      count += 1;
      label = `${base} (${count})`;
    }
    seen.set(key, count);
    used.add(normalizeHeader(label));
    return label;
  });
  const data = matrix.slice(headerRow + 1).filter(row => row.some(cell => cell !== null && String(cell).trim()));
  const mapping = suggestMapping(headers);
  const normalizedName = normalizeHeader(name);
  const kind = /resumo|dashboard|dinamica|pivot|analise/.test(normalizedName) ? "summary"
    : /auxiliar|parametro|config/.test(normalizedName) ? "auxiliary" : "table";
  const mode = mapping.outcome !== undefined || mapping.operator !== undefined ? "form"
    : mapping.marginPercent !== undefined || mapping.marginAmount !== undefined ? "margin"
    : mapping.order !== undefined || mapping.amount !== undefined ? "billing" : "base";
  const score = Object.keys(mapping).length * 10 + (/base|dados|faturamento/.test(normalizedName) ? 20 : 0)
    - (kind !== "table" ? 100 : 0) + (data.length ? 1 : -1000);
  return { name, headerRow, headers, rows: data.length, sample: data.slice(0, 5), kind, mapping, mode, score };
}

export function mappingErrors(mode: ImportMode, mapping: Partial<Record<ImportField, number>>) {
  const errors: string[] = [];
  if (mapping.code === undefined && mapping.name === undefined) errors.push("Associe o código ou o nome do cliente.");
  if (mode === "base" && (mapping.code === undefined || mapping.name === undefined)) errors.push("A base principal exige código e nome.");
  if (mode === "billing" && mapping.order === undefined) errors.push("Associe o número do pedido para reconciliar o faturamento.");
  if (mode === "margin" && mapping.marginPercent === undefined && mapping.marginAmount === undefined) errors.push("Associe pelo menos um campo de margem.");
  if (mode === "form" && mapping.code === undefined) errors.push("As respostas exigem código do cliente.");
  const indexes = Object.values(mapping);
  if (new Set(indexes).size !== indexes.length) errors.push("Uma coluna não pode representar dois campos diferentes.");
  return errors;
}

export type ImportRecord = { rowNumber: number; values: Partial<Record<ImportField, Cell>> };
export type ImportCounts = { processed: number; created: number; updated: number; unchanged: number; rejected: number; byCode: number; byName: number; unmatched: number; ordersValidated: number; conflicts: number; protected: number; responses: number; reactivated: number };
export const emptyCounts = (): ImportCounts => ({ processed: 0, created: 0, updated: 0, unchanged: 0, rejected: 0, byCode: 0, byName: 0, unmatched: 0, ordersValidated: 0, conflicts: 0, protected: 0, responses: 0, reactivated: 0 });
export type ImportIssue = { row: number; kind: "error" | "conflict" | "unmatched" | "protected" | "warning"; message: string };
export type BatchResult = { counts: ImportCounts; issues: ImportIssue[] };

export function normalizeRecord(record: ImportRecord, today = new Date()) {
  const values: Partial<Record<ImportField, Cell>> = {};
  const warnings: string[] = [];
  const numbers: ImportField[] = ["amount", "weight", "historicalAmount", "purchases", "inactiveDays", "marginPercent", "marginAmount", "creditLimit", "quantity", "potentialAmount", "potentialWeight"];
  const dates: ImportField[] = ["lastPurchase", "orderDate"];
  for (const [key, raw] of Object.entries(record.values)) {
    const field = key as ImportField;
    if (!(field in fieldAliases) || raw === null || String(raw).trim() === "") continue;
    if (numbers.includes(field)) {
      let number = numericValue(raw);
      if (number === null && (field === "potentialAmount" || field === "potentialWeight")) {
        number = numericValue(String(raw).match(/[-+]?\d[\d.,]*/)?.[0]);
        if (number !== null) warnings.push(`${fieldAliases[field][0]}: ${String(raw)}`);
      }
      if (number === null) warnings.push(`${fieldAliases[field][0]} inválido: ignorado.`);
      else values[field] = number;
    } else if (dates.includes(field)) {
      const date = dateValue(raw, today);
      if (date) values[field] = date;
      else warnings.push(`${fieldAliases[field][0]} inválida: ignorada.`);
    } else {
      let text = String(raw).trim().replace(/\s+/g, " ");
      if (field === "code") text = text.toUpperCase();
      if (field === "state") text = normalizeState(text);
      if (["cnpj", "postalCode", "phone", "whatsapp"].includes(field)) text = text.replace(/\D/g, "");
      values[field] = text;
    }
  }
  const details = warnings.filter(warning => warning.startsWith("Valor potencial:") || warning.startsWith("Peso potencial:"));
  if (details.length) values.notes = [values.notes, ...details].filter(Boolean).join(" · ");
  return { values, warnings };
}
