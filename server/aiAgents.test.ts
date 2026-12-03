import { describe, expect, it } from "vitest";
import { normalizeAgentDecision, shouldEscalate } from "./aiAgents";

describe("AI agent decisions", () => {
  it("normaliza e limita uma decisão", () => {
    const decision = normalizeAgentDecision({ route: "other", intent: "compra", leadStage: "invalid", confidence: 3, collected: { name: "  Cliente ABR  ", product: "Chapa" }, reply: "Olá", reason: "interesse" });
    expect(decision.route).toBe("triage");
    expect(decision.leadStage).toBe("novo");
    expect(decision.confidence).toBe(1);
    expect(decision.collected.name).toBe("Cliente ABR");
  });
  it("detecta escalonamento técnico", () => {
    const decision = normalizeAgentDecision({ route: "triage", intent: "dúvida técnica", leadStage: "qualificando", confidence: .8, reply: "", reason: "" });
    expect(shouldEscalate(decision)).toBe(true);
  });
});
