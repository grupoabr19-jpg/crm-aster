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
  return { baseUrl, headers: { apikey: ENV.evolutionApiKey, origin: ENV.frontendUrl, "content-type": "application/json" } };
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
  listInstances: async () => parseInstances(await request<unknown>("/instance/fetchInstances")),
  connectInstance: (instanceName: string) => request<unknown>(`/instance/connect/${encodeURIComponent(instanceName)}`),
  deleteInstance: (instanceName: string) => request<unknown>(`/instance/delete/${encodeURIComponent(instanceName)}`, { method: "DELETE" }),
  setWebhook: (instanceName: string, url: string) => request<unknown>(`/webhook/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url,
        webhookByEvents: false,
        webhookBase64: false,
        events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "SEND_MESSAGE", "CONNECTION_UPDATE", "CONTACTS_UPSERT"],
      },
    }),
  }),
  enableGroupMessages: async (instanceName: string) => {
    const current = asRecord(await request<unknown>(`/settings/find/${encodeURIComponent(instanceName)}`));
    const settings = asRecord(current.settings ?? current);
    const setting = (camel: string, snake: string) => settings[camel] ?? settings[snake];
    return request<unknown>(`/settings/set/${encodeURIComponent(instanceName)}`, {
      method: "POST",
      body: JSON.stringify({
        rejectCall: Boolean(setting("rejectCall", "reject_call")),
        msgCall: String(setting("msgCall", "msg_call") ?? ""),
        groupsIgnore: false,
        alwaysOnline: Boolean(setting("alwaysOnline", "always_online")),
        readMessages: Boolean(setting("readMessages", "read_messages")),
        readStatus: Boolean(setting("readStatus", "read_status")),
        syncFullHistory: Boolean(setting("syncFullHistory", "sync_full_history")),
      }),
    });
  },
  getBase64FromMediaMessage: (instanceName: string, message: unknown) => request<unknown>(`/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ message, convertToMp4: false }),
  }),
  createInstance: async (instanceName: string) => {
    const existing = parseInstances(await request<unknown>("/instance/fetchInstances"));
    const alreadyExists = existing.some(item => getInstanceName(item) === instanceName);
    if (alreadyExists) throw new EvolutionApiError(409, `A instância "${instanceName}" já existe. Escolha outro nome.`);
    return request<unknown>("/instance/create", { method: "POST", body: JSON.stringify({ instanceName, integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: true }) });
  },
  connectionState: (instanceName: string) => request<unknown>(`/instance/connectionState/${encodeURIComponent(instanceName)}`),
  fetchProfilePicture: (instanceName: string, number: string) => request<unknown>(`/chat/fetchProfilePictureUrl/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number }),
  }),
  fetchContacts: (instanceName: string) => request<unknown>(`/chat/findContacts/${encodeURIComponent(instanceName)}`, { method: "POST", body: JSON.stringify({ where: {} }) }),
  sendText: (instanceName: string, number: string, text: string) => request<unknown>(`/message/sendText/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number, text }),
  }),
  sendMedia: (instanceName: string, number: string, mediaType: "image" | "video" | "audio" | "document", media: string, caption = "") => request<unknown>(`/message/sendMedia/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number, mediatype: mediaType, media, caption }),
  }),
};
