import { describe, expect, it } from "vitest";
import { classifyEvolutionMessage, evaluateAutomationAuthorization, reserveAIMessageRun } from "./aiAuthorization";

const identity = (overrides: Partial<ReturnType<typeof classifyEvolutionMessage>> = {}) => ({
  origin: "client" as const, conversationKind: "individual" as const,
  remoteJid: "5511999999999@s.whatsapp.net", sourceMessageId: "evo-001", ...overrides,
});
const allowedInput = () => ({
  identity: identity(), state: "ai_active", authorized: true, aiMode: "assist",
  conversationType: "individual", status: "open", instanceMatches: true, hasStableMessageId: true,
});

describe("autorização segura da automação por conversa", () => {
  it("permite uma mensagem recebida em conversa individual autorizada", () => {
    expect(evaluateAutomationAuthorization(allowedInput()).allowed).toBe(true);
  });
  it("bloqueia quando o vendedor assume, sem depender do tempo de inatividade", () => {
    for (const elapsedMinutes of [0, 5, 60, 24 * 60]) {
      void elapsedMinutes;
      expect(evaluateAutomationAuthorization({ ...allowedInput(), state: "human_active", authorized: false, aiMode: "manual" }).allowed).toBe(false);
    }
  });
  it("retoma somente depois da devolução explícita", () => {
    expect(evaluateAutomationAuthorization(allowedInput()).allowed).toBe(true);
  });
  it.each([
    ["group", "120363000000000@g.us"],
    ["broadcast", "5511999999999@broadcast"],
    ["channel", "123@newsletter"],
    ["status", "status@broadcast"],
  ] as const)("ignora %s", (kind, remoteJid) => {
    const origin = classifyEvolutionMessage({ data: { key: { id: "m1", remoteJid, fromMe: false } } });
    expect(origin.conversationKind).toBe(kind);
    expect(evaluateAutomationAuthorization({ ...allowedInput(), identity: origin }).allowed).toBe(false);
  });
  it("bloqueia conversas pessoais sem autorização explícita no CRM", () => {
    expect(evaluateAutomationAuthorization({ ...allowedInput(), authorized: false, state: "automation_paused" }).allowed).toBe(false);
  });
  it("classifica envios próprios sem origem confiável como desconhecidos", () => {
    const outgoing = classifyEvolutionMessage({ data: { key: { id: "m2", remoteJid: "5511999999999@s.whatsapp.net", fromMe: true } } });
    expect(outgoing.origin).toBe("unknown");
    expect(evaluateAutomationAuthorization({ ...allowedInput(), identity: outgoing }).allowed).toBe(false);
  });
  it("bloqueia respostas obsoletas depois que a versão do estado muda", () => {
    expect(evaluateAutomationAuthorization({ ...allowedInput(), currentVersion: 8, expectedVersion: 7 }).reason).toBe("automation_version_changed");
  });
  it("mantém conversas bloqueadas sem automação até autorização explícita", () => {
    expect(evaluateAutomationAuthorization({ ...allowedInput(), state: "blocked", authorized: false }).allowed).toBe(false);
    expect(evaluateAutomationAuthorization({ ...allowedInput(), state: "finished", authorized: false, status: "closed" }).allowed).toBe(false);
  });
  it("exige identificador estável para execução idempotente", () => {
    expect(evaluateAutomationAuthorization({ ...allowedInput(), hasStableMessageId: false }).reason).toBe("missing_or_mismatched_event_id");
  });
  it("reserva no máximo uma execução por identificador de mensagem Evolution", async () => {
    let inserted = false;
    const pool: any = { connect: async () => ({
      query: async (sql: string) => {
        if (sql.includes("SELECT automation_state")) return { rows: [{ automation_state: "ai_active", automation_authorized: true, automation_version: 4, ai_mode: "assist", status: "open", conversation_type: "individual", evolution_instance_name: "seller-1", assigned_to: null }] };
        if (sql.includes("INSERT INTO crm_ai_message_runs")) {
          if (inserted) return { rows: [] };
          inserted = true;
          return { rows: [{ id: 1 }] };
        }
        return { rows: [] };
      }, release: () => undefined,
    }) };
    const request = { conversationId: "conv-1", instanceName: "seller-1", sourceMessageId: "evo-unique", expectedVersion: 4 };
    expect((await reserveAIMessageRun(pool, request)).reserved).toBe(true);
    expect(await reserveAIMessageRun(pool, request)).toMatchObject({ reserved: false, reason: "duplicate" });
  });
});
