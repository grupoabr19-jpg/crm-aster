import { describe, expect, it } from "vitest";
import { routeInput, routeLifecycleInput, stopMessageInput, visitInput } from "./radarFrontend";

const base = {
  contactId: "11111111-1111-4111-8111-111111111111",
  result: "Contato realizado" as const,
  saleOutcome: "opportunity" as const,
};

describe("relatório de visita comercial", () => {
  it("exige justificativa para venda perdida", () => {
    expect(visitInput.safeParse({ ...base, result: "Venda perdida", saleOutcome: "lost" }).success).toBe(false);
    expect(visitInput.safeParse({ ...base, result: "Venda perdida", saleOutcome: "lost", lossReason: "Cliente sem orçamento aprovado." }).success).toBe(true);
  });

  it("aceita oportunidade em andamento sem encerrar o card", () => {
    expect(visitInput.safeParse({ ...base, nextAction: "Retornar na próxima semana" }).success).toBe(true);
  });

  it("restringe a evidência aos formatos de imagem previstos", () => {
    expect(visitInput.safeParse({ ...base, photo: { dataBase64: "AAAA", mime: "application/pdf", name: "arquivo.pdf" } }).success).toBe(false);
  });

  it("aceita resultados de campo e agenda um follow-up com data", () => {
    expect(visitInput.safeParse({ ...base, result: "Cotação solicitada", nextAction: "Enviar proposta", nextActionAt: "2026-12-01T13:00:00.000Z" }).success).toBe(true);
    expect(visitInput.safeParse({ ...base, result: "Não encontrado" }).success).toBe(true);
  });
});

describe("radar route planning", () => {
  const stop = { customerId: "11111111-1111-4111-8111-111111111111", prospectId: null };

  it("accepts seller, start time and planned duration", () => {
    const parsed = routeInput.safeParse({
      name: "Sul de Minas", routeDate: "2026-11-30", sellerName: "Vendedor Externo",
      startTime: "07:30", visitDurationMinutes: 45, stops: [stop], origin: null, destination: null,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects invalid schedule data", () => {
    expect(routeInput.safeParse({ name: "Rota", routeDate: "2026-11-30", startTime: "29:90", visitDurationMinutes: 5, stops: [stop] }).success).toBe(false);
  });

  it("requires a meaningful cancellation reason", () => {
    expect(routeLifecycleInput.safeParse({ status: "cancelled", cancelReason: "x" }).success).toBe(false);
    expect(routeLifecycleInput.safeParse({ status: "cancelled", cancelReason: "Cliente pediu reagendamento" }).success).toBe(true);
  });

  it("accepts only audited visit message types", () => {
    expect(stopMessageInput.safeParse({ kind: "reminder" }).success).toBe(true);
    expect(stopMessageInput.safeParse({ kind: "marketing-blast" }).success).toBe(false);
  });
});
