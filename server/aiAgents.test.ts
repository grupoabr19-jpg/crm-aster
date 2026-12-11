import { describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ getPool: vi.fn() }));
import { getPool } from "./db";
import { chooseSalesHandoffTarget, isWithinBusinessHours, mergeCollected, normalizeAgentDecision, salesAgentReply, setConversationAIMode, shouldEscalate } from "./aiAgents";

describe("AI agent decisions", () => {
  it("routes to the online territorial seller before any fallback", () => {
    const now = Date.now();
    const territory = { name: "Vendedora territorial", email: "territory@example.test", availability_status: "available", last_seen_at: new Date(now) };
    const fallback = { name: "Plantão Comercial", email: "backup@example.test", availability_status: "available", last_seen_at: new Date(now) };
    const route = chooseSalesHandoffTarget(territory, [fallback], now);
    expect(route.assigned?.email).toBe(territory.email);
    expect(route.transferKind).toBe("territorial");
    expect(route.transferResult).toBe("assigned");
  });

  it("uses an available contingency seller when the territorial owner is offline", () => {
    const now = Date.now();
    const territory = { name: "Vendedora territorial", email: "territory@example.test", availability_status: "available", last_seen_at: new Date(now - 180_000) };
    const fallback = { name: "Plantão Comercial", email: "backup@example.test", availability_status: "available", last_seen_at: new Date(now), department_id: "commercial", department_name: "Comercial" };
    const route = chooseSalesHandoffTarget(territory, [fallback], now);
    expect(route.assigned?.email).toBe(fallback.email);
    expect(route.availabilityAtTransfer).toBe("offline");
    expect(route.transferKind).toBe("contingency");
  });

  it("keeps an unassigned conversation queued when all sellers are unavailable", () => {
    const now = Date.now();
    const territory = { name: "Vendedora territorial", email: "territory@example.test", availability_status: "unavailable", last_seen_at: new Date(now) };
    const offline = { name: "Plantão Comercial", email: "backup@example.test", availability_status: "available", last_seen_at: new Date(now - 180_000) };
    const route = chooseSalesHandoffTarget(territory, [offline], now);
    expect(route.assigned).toBeUndefined();
    expect(route.transferResult).toBe("queued");
    expect(route.transferKind).toBe("contingency");
  });

  it("accepts only callback times inside the configured local business hours", () => {
    const schedule = { tue: { start: "08:00", end: "18:00" } };
    expect(isWithinBusinessHours(new Date("2026-12-08T12:00:00.000Z"), "America/Sao_Paulo", schedule)).toBe(true);
    expect(isWithinBusinessHours(new Date("2026-12-08T22:00:00.000Z"), "America/Sao_Paulo", schedule)).toBe(false);
    expect(isWithinBusinessHours(new Date("2026-12-13T12:00:00.000Z"), "America/Sao_Paulo", schedule)).toBe(false);
  });

  it("keeps explicit AI pause separate from attendant assignment", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "conversation-1", evolution_instance_name: "instance-1", automation_state: "ai_active", automation_authorized: true, assigned_to: "seller@example.test" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query, connect: vi.fn().mockResolvedValue({ query: clientQuery, release: vi.fn() }) } as any);
    await setConversationAIMode("conversation-1", "manual");
    expect(clientQuery.mock.calls[2][0]).toContain("automation_state=$2");
    expect(clientQuery.mock.calls[2][1]).toEqual(["conversation-1", "automation_paused", false, null]);
    expect(clientQuery.mock.calls[2][0]).toContain("assigned_to=CASE WHEN $2='human_active'");
  });

  it("normaliza e limita uma decisão", () => {
    const decision = normalizeAgentDecision({ route: "other", intent: "compra", leadStage: "invalid", confidence: 3, collected: { name: "  Cliente ABR  ", product: "Chapa", city: " Cambuí ", state: "mg" }, reply: "Olá", reason: "interesse" });
    expect(decision.route).toBe("triage");
    expect(decision.leadStage).toBe("novo");
    expect(decision.confidence).toBe(1);
    expect(decision.collected.name).toBe("Cliente ABR");
    expect(decision.collected.state).toBe("MG");
  });
  it("accepts a callback time only when it carries an explicit timezone", () => {
    expect(normalizeAgentDecision({ collected: { callbackAt: "2026-12-09T10:30:00-03:00" } }).collected.callbackAt)
      .toBe("2026-12-09T13:30:00.000Z");
    expect(normalizeAgentDecision({ collected: { callbackAt: "2026-12-09T10:30:00" } }).collected.callbackAt)
      .toBeUndefined();
  });
  it("keeps facts collected in earlier turns when the latest decision omits them", () => {
    expect(mergeCollected(
      { city: "Cambuí", state: "MG", product: "telha" },
      { need: "cobertura" }
    )).toEqual({
      city: "Cambuí",
      state: "MG",
      product: "telha",
      need: "cobertura",
    });
  });
  it("detecta escalonamento técnico", () => {
    const decision = normalizeAgentDecision({ route: "triage", intent: "dúvida técnica", leadStage: "qualificando", confidence: .8, reply: "", reason: "" });
    expect(shouldEscalate(decision)).toBe(true);
  });
  it("bloqueia preços e dimensionamento na resposta do agente comercial", () => {
    expect(salesAgentReply("Quanto custa a telha?", "R$ 50", true)).not.toContain("R$ 50");
    expect(salesAgentReply("Quais telhas vendem?", "A telha custa 50 reais", true)).not.toContain("50 reais");
    expect(salesAgentReply("Qual espessura para um vão de 8 m?", "Use 3 mm", true)).toContain("equipe técnica");
    expect(salesAgentReply("Quais telhas vendem?", "Recomendo usar 3 mm de espessura", true)).toContain("equipe técnica");
    expect(salesAgentReply("Quais produtos vendem?", "Vendemos telhas e chapas.", true)).toBe("Vendemos telhas e chapas.");
  });
});
