import type { ImportRecord, ImportMode, ImportField } from "../../../shared/spreadsheet";
export type PendingImport = {
  config: { id: string; fileName: string; sheet: string; mode: ImportMode; totalRows: number;
    mapping: Partial<Record<ImportField, number>>; headerRow: number; fullBase: boolean; marginThreshold: number | null; marginBoost: number };
  rows: ImportRecord[];
};
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("crm-spreadsheet-resume", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pending");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Não foi possível guardar os lotes para retomada neste navegador."));
  });
}
export async function pendingImport(action: "read" | "write" | "clear", userKey: string, value?: PendingImport): Promise<PendingImport | undefined> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("pending", action === "read" ? "readonly" : "readwrite");
      const store = tx.objectStore("pending");
      const request = action === "read" ? store.get(userKey) : action === "write" ? store.put(value, userKey) : store.delete(userKey);
      let result: PendingImport | undefined;
      request.onsuccess = () => { if (action === "read") result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(new Error("Falha ao guardar os lotes para retomada."));
      tx.onabort = () => reject(new Error("Não foi possível guardar os lotes. Confira o espaço disponível no navegador."));
    });
  } finally { db.close(); }
}
