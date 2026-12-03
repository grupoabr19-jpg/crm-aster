import * as XLSX from "xlsx";
import { inspectSheet, type Cell, type ImportField, type ImportRecord } from "../../../shared/spreadsheet";

let workbook: XLSX.WorkBook | undefined;
self.onmessage = async (event: MessageEvent<{ file?: File; sheet?: string; headerRow?: number; prepare?: boolean; mapping?: Partial<Record<ImportField, number>> }>) => {
  try {
    if (event.data.file) {
      const data = await event.data.file.arrayBuffer();
      if (/\.(csv|tsv|txt)$/i.test(event.data.file.name)) {
        let content = new TextDecoder("utf-8").decode(data);
        if (content.includes("\uFFFD")) content = new TextDecoder("windows-1252").decode(data);
        workbook = XLSX.read(content, { type: "string", raw: true });
      } else workbook = XLSX.read(data, { type: "array" });
    }
    if (!workbook) throw new Error("Selecione um arquivo.");
    if (event.data.prepare) {
      const sheet = workbook.Sheets[event.data.sheet ?? ""];
      if (!sheet || event.data.headerRow === undefined || !event.data.mapping) throw new Error("Confira a aba e o mapeamento.");
      const matrix = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, range: 0, defval: null, blankrows: true, raw: false });
      const records: ImportRecord[] = [];
      for (let index = event.data.headerRow + 1; index < matrix.length; index++) {
        const row = matrix[index];
        if (!row.some(value => value !== null && String(value).trim())) continue;
        const values: ImportRecord["values"] = {};
        for (const [key, column] of Object.entries(event.data.mapping)) {
          const field = key as ImportField;
          if (column === undefined) continue;
          const cell = sheet[XLSX.utils.encode_cell({ r: index, c: column })];
          let value = row[column] ?? null;
          if (cell?.t === "n") {
            if (["lastPurchase", "orderDate", "startedAt", "completedAt"].includes(field)) {
              const date = XLSX.SSF.parse_date_code(cell.v, { date1904: workbook.Workbook?.WBProps?.date1904 });
              if (date) {
                value = `${String(date.y).padStart(4, "0")}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
                if (field === "startedAt" || field === "completedAt") value += `T${String(date.H).padStart(2, "0")}:${String(date.M).padStart(2, "0")}:${String(date.S).padStart(2, "0")}-03:00`;
              }
            } else if (["cnpj", "postalCode"].includes(field)) value = String(cell.v).padStart(field === "cnpj" ? 14 : 8, "0");
            else if (field === "marginPercent" && String(cell.w ?? cell.z ?? "").includes("%")) value = cell.v * 100;
            else if (!["code", "order", "item", "invoice", "phone", "whatsapp"].includes(field)) value = cell.v;
          }
          values[field] = value;
        }
        records.push({ rowNumber: index + 1, values });
      }
      if (!records.length) throw new Error("A aba não contém linhas de dados.");
      if (records.length > 500_000) throw new Error("Divida arquivos com mais de 500 mil linhas.");
      self.postMessage({ records });
      return;
    }
    const sheets = (event.data.sheet ? [event.data.sheet] : workbook.SheetNames).map(name => {
      const sheet = workbook!.Sheets[name];
      if (!sheet) throw new Error("Aba não encontrada.");
      const matrix = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, range: 0, defval: null, blankrows: true, raw: false });
      return inspectSheet(name, matrix, event.data.headerRow);
    });
    self.postMessage({ sheets });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Não foi possível ler o arquivo." });
  }
};
