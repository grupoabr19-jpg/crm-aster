import XLSX from "xlsx";
import { resolve } from "node:path";

const file = resolve(process.argv[2] || "Radar comercial/planilhas/Gestão da Produção.xlsx");
const workbook = XLSX.readFile(file, { cellDates: false });
const sheet = workbook.Sheets["Gestao da ProdV6"] ?? workbook.Sheets[workbook.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
const normalize = value => String(value ?? "").trim();
const definitions = {
  current: ["Pedido", "Item do PA", "NF"],
  production: ["Pedido", "Item do PA", "OP", "NF"],
  logistics: ["Pedido", "Item do PA", "OP", "Num. Picking", "Num. Draft", "NF"],
  commercial: ["Pedido", "Item do PA", "Qtd Pedido", "Total"],
  commercialInvoice: ["Pedido", "Item do PA", "Qtd Pedido", "Total", "NF"],
};
const audit = fields => {
  const groups = new Map();
  for (const row of rows) {
    const key = fields.map(field => normalize(row[field])).join("|");
    const items = groups.get(key) ?? [];
    items.push(row);
    groups.set(key, items);
  }
  const repeated = [...groups.values()].filter(items => items.length > 1);
  return {
    fields,
    rows: rows.length,
    keys: groups.size,
    repeatedKeys: repeated.length,
    repeatedRows: repeated.reduce((total, items) => total + items.length - 1, 0),
    maximumGroup: Math.max(0, ...repeated.map(items => items.length)),
  };
};
console.log(JSON.stringify({ file, sheet: sheet["!ref"], audits: Object.fromEntries(Object.entries(definitions).map(([name, fields]) => [name, audit(fields)])) }, null, 2));
const currentFields = definitions.current;
const groups = new Map();
for (const row of rows) {
  const key = currentFields.map(field => normalize(row[field])).join("|");
  const items = groups.get(key) ?? []; items.push(row); groups.set(key, items);
}
const mapped = ["Cliente", "Cidade", "UF", "Pedido", "Data Entrada Pedido", "CanaL", "Vendedor", "Região", "Item do PA", "Qtd Pedido", "Data Nota Fiscal", "NF", "Peso NF", "Fat R$"];
const changed = Object.fromEntries(mapped.map(field => [field, 0]));
for (const items of groups.values()) if (items.length > 1) for (const field of mapped) {
  if (new Set(items.map(row => normalize(row[field]))).size > 1) changed[field]++;
}
console.log(JSON.stringify({ duplicatedCurrentKeysWithMappedFieldDifferences: changed }, null, 2));
