import { ENV } from "./_core/env";

export class EvolutionApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "EvolutionApiError";
  }
}

function getConfig() {
  const baseUrl = ENV.evolutionApiUrl.replace(/\/$/, "");
  if (!baseUrl || !ENV.evolutionApiKey) {
    throw new Error("Evolution API is not configured");
  }
  return { baseUrl, headers: { apikey: ENV.evolutionApiKey, "content-type": "application/json" } };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function getInstanceName(value: unknown): string | undefined {
  const record = asRecord(value);
  const instance = asRecord(record.instance);
  const name = record.name ?? record.instanceName ?? instance.instanceName ?? instance.name;
  return typeof name === "string" ? name : undefined;
}

function parseInstances(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const instances = asRecord(value).instances;
  if (Array.isArray(instances)) return instances;
  throw new Error("Evolution API retornou uma lista de instâncias inválida");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { baseUrl, headers } = getConfig();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000), headers: { ...headers, origin: "https://grupoabr.agenciaverticale.com.br", ...(init?.headers ?? {}) } });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "erro de rede";
    throw new Error(`Não foi possível acessar a Evolution API: ${detail}`);
  }
  const body = await response.text();
  let data: unknown = body;
  try { data = body ? JSON.parse(body) : null; } catch { /* keep text */ }
  if (!response.ok) {
    const detail = typeof data === "object" && data !== null ? JSON.stringify(data) : String(data || "sem detalhes");
    throw new EvolutionApiError(response.status, `Evolution API retornou ${response.status}: ${detail.slice(0, 500)}`);
  }
  return data as T;
}

export const evolutionApi = {
  instanceName: () => ENV.evolutionInstanceName,
  listInstances: async () => parseInstances(await request<unknown>("/instance/fetchInstances")),
  connectInstance: (instanceName: string) => request<unknown>(`/instance/connect/${encodeURIComponent(instanceName)}`),
  deleteInstance: (instanceName: string) => request<unknown>(`/instance/delete/${encodeURIComponent(instanceName)}`, { method: "DELETE" }),
  createInstance: async (instanceName: string) => {
    const existing = parseInstances(await request<unknown>("/instance/fetchInstances"));
    const alreadyExists = existing.some(item => getInstanceName(item) === instanceName);
    if (alreadyExists) throw new EvolutionApiError(409, `A instância "${instanceName}" já existe. Escolha outro nome.`);
    return request<unknown>("/instance/create", { method: "POST", body: JSON.stringify({ instanceName, integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: true }) });
  },
  connectionState: () => request<unknown>(`/instance/connectionState/${encodeURIComponent(ENV.evolutionInstanceName)}`),
  fetchProfilePicture: (number: string) => request<unknown>(`/chat/fetchProfilePictureUrl/${encodeURIComponent(ENV.evolutionInstanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number }),
  }),
  sendText: (number: string, text: string) => request<unknown>(`/message/sendText/${encodeURIComponent(ENV.evolutionInstanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number, text }),
  }),
};
