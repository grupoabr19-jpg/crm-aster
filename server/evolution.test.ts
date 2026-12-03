import { afterEach, describe, expect, it, vi } from "vitest";
import { evolutionApi, EvolutionApiError } from "./evolution";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Evolution API integration", () => {
  it("envia texto com instância e autenticação configuradas", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "https://evolution.example.test"); vi.stubEnv("EVOLUTION_API_KEY", "secret"); vi.stubEnv("EVOLUTION_INSTANCE_NAME", "abr");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ key: { id: "msg-1" } }), { status: 200 })); vi.stubGlobal("fetch", fetchMock);
    await expect(evolutionApi.sendText("5535999999999", "Olá")).resolves.toMatchObject({ key: { id: "msg-1" } });
    expect(fetchMock).toHaveBeenCalledWith("https://evolution.example.test/message/sendText/abr", expect.objectContaining({ method: "POST", body: JSON.stringify({ number: "5535999999999", text: "Olá" }) }));
    expect(fetchMock.mock.calls[0][1].headers.apikey).toBe("secret");
  });

  it("transforma falha remota em erro controlado", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "https://evolution.example.test"); vi.stubEnv("EVOLUTION_API_KEY", "secret");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "offline" }), { status: 503 })));
    await expect(evolutionApi.connectionState()).rejects.toBeInstanceOf(EvolutionApiError);
  });

  it("solicita o QR code para conectar uma instância", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "https://evolution.example.test"); vi.stubEnv("EVOLUTION_API_KEY", "secret");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ base64: "data:image/png;base64,qr" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(evolutionApi.connectInstance("abr")).resolves.toMatchObject({ base64: "data:image/png;base64,qr" });
    expect(fetchMock).toHaveBeenCalledWith("https://evolution.example.test/instance/connect/abr", expect.objectContaining({
      headers: expect.objectContaining({ apikey: "secret" }),
    }));
    expect(fetchMock.mock.calls[0][1].method).toBeUndefined();
  });

  it("exclui uma instância usando DELETE", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "https://evolution.example.test"); vi.stubEnv("EVOLUTION_API_KEY", "secret");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "deleted" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await evolutionApi.deleteInstance("abr");
    expect(fetchMock).toHaveBeenCalledWith("https://evolution.example.test/instance/delete/abr", expect.objectContaining({ method: "DELETE" }));
  });

  it("cria instância quando a listagem vem envelopada pela API", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "https://evolution.example.test"); vi.stubEnv("EVOLUTION_API_KEY", "secret");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ instances: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ instance: { instanceName: "abr" } }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await evolutionApi.createInstance("abr");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://evolution.example.test/instance/create", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ instanceName: "abr", integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: true }),
    }));
  });
});
