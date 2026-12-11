import { describe, expect, it } from "vitest";
import { calculateOrderDraftTotals } from "./orderDrafts";

describe("CRM order draft totals", () => {
  it("rounds each item and keeps commercial quantity separate from weight", () => {
    expect(calculateOrderDraftTotals([
      { description: "Barra", quantity: 2, unit: "barra", weightKg: 18.5, unitPrice: 12.345 },
      { description: "Chapa", quantity: 1.25, unit: "m²", unitPrice: 20 },
    ], 1.11, 4.5)).toEqual({ lineTotals: [24.69, 25], subtotal: 49.69, discount: 1.11, freight: 4.5, total: 53.08 });
  });

  it("rejects a discount above the item subtotal", () => {
    expect(() => calculateOrderDraftTotals([{ description: "Item", quantity: 1, unit: "un", unitPrice: 5 }], 5.01, 0))
      .toThrow("O desconto não pode ser maior que o subtotal dos itens.");
  });

  it("rounds discount and freight before calculating the CRM total", () => {
    expect(calculateOrderDraftTotals([{ description: "Item", quantity: 3, unit: "kg", unitPrice: 1.005 }], 0.105, 0.105))
      .toEqual({ lineTotals: [3.02], subtotal: 3.02, discount: 0.11, freight: 0.11, total: 3.02 });
  });
});
