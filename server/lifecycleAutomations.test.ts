import { describe, expect, it } from "vitest";
import { parseLifecycleReply } from "./lifecycleAutomations";

describe("lifecycle automation replies", () => {
  it("accepts NPS scores from zero to ten with an optional comment", () => {
    expect(parseLifecycleReply("nps", "10 - Atendimento excelente")).toEqual({
      kind: "nps",
      score: 10,
      comment: "Atendimento excelente",
    });
    expect(parseLifecycleReply("nps", "0")).toEqual({ kind: "nps", score: 0, comment: "" });
    expect(parseLifecycleReply("nps", "11")).toBeNull();
    expect(parseLifecycleReply("nps", "1.5")).toBeNull();
    expect(parseLifecycleReply("nps", "não sei")).toBeNull();
  });

  it("maps delivery choices and captures the customer's description", () => {
    expect(parseLifecycleReply("delivery_confirmation", "1")).toMatchObject({
      kind: "delivery",
      responseType: "confirmed",
    });
    expect(parseLifecycleReply("delivery_confirmation", "2 - A caixa veio danificada")).toMatchObject({
      kind: "delivery",
      responseType: "divergence",
      details: "A caixa veio danificada",
    });
    expect(parseLifecycleReply("delivery_confirmation", "3")).toMatchObject({
      kind: "delivery",
      responseType: "missing",
      details: "",
    });
    expect(parseLifecycleReply("delivery_confirmation", "4 - Atrasou muito")).toMatchObject({
      kind: "delivery",
      responseType: "delivery_problem",
    });
    expect(parseLifecycleReply("delivery_confirmation", "bom dia")).toBeNull();
  });
});
