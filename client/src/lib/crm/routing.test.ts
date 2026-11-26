import { describe, expect, it } from "vitest";
import { simulateRouting } from "./routing";

describe("simulateRouting", () => {
  it("resolves city, state, segment, and function to one demonstrative owner", () => {
    const result = simulateRouting({ city: "Cambuí", state: "MG", segment: "Varejo", salesFunction: "VARE" });
    expect(result.status).toBe("assigned");
    expect(result.owner).toBe("Marina Costa");
  });

  it("allows the same demonstrative owner to cover VARE and VCORP", () => {
    const vare = simulateRouting({ city: "Cambuí", state: "MG", segment: "Varejo", salesFunction: "VARE" });
    const vcorp = simulateRouting({ city: "Cambuí", state: "MG", segment: "Varejo", salesFunction: "VCORP" });
    expect(vare.status).toBe("assigned");
    expect(vcorp.status).toBe("assigned");
    expect(vare.owner).toBe(vcorp.owner);
  });

  it("sends overlapping eligible owners to human review", () => {
    const result = simulateRouting({ city: "Itatiba", state: "SP", segment: "Varejo", salesFunction: "VARE" });
    expect(result.status).toBe("review");
    expect(result.reason).toMatch(/Mais de um responsável/);
  });

  it("uses DDD only as auxiliary context when the city is not covered", () => {
    const result = simulateRouting({ city: "Santos", state: "SP", segment: "Atacado", salesFunction: "Atacado", ddd: "13" });
    expect(result.status).toBe("review");
    expect(result.note).toContain("DDD 13");
  });

  it("routes incomplete location or classification to human review", () => {
    const noCity = simulateRouting({ city: "", state: "MG", segment: "Varejo", salesFunction: "VARE" });
    const noFunction = simulateRouting({ city: "Cambuí", state: "MG", segment: "Varejo", salesFunction: "" });
    expect(noCity.status).toBe("review");
    expect(noFunction.status).toBe("review");
  });
});
