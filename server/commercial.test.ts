import { describe, expect, it } from "vitest";
import { opportunityStatusForStage } from "./commercial";

describe("Kanban opportunity lifecycle", () => {
  it.each(["Ganho", "Perda", "PERDIDO"])("fecha o card em %s", stage => expect(opportunityStatusForStage(stage)).toBe("closed"));
  it.each(["Oportunidade", "Qualificação", "Cotação", "Negociação"])("mantém o card aberto em %s", stage => expect(opportunityStatusForStage(stage)).toBe("open"));
});
