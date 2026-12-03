import { describe, expect, it } from "vitest";
import { canTransitionOrder } from "./orderLifecycle";

describe("order lifecycle", () => {
  it.each([
    ["pending", "invoiced"], ["pending", "lost"], ["invoiced", "shipped"],
    ["invoiced", "lost"], ["shipped", "delivered"], ["shipped", "lost"],
  ])("permite %s -> %s", (from, to) => expect(canTransitionOrder(from, to)).toBe(true));

  it.each([
    ["pending", "delivered"], ["invoiced", "delivered"], ["shipped", "invoiced"],
    ["delivered", "pending"], ["lost", "pending"], ["unknown", "pending"],
  ])("bloqueia %s -> %s", (from, to) => expect(canTransitionOrder(from, to)).toBe(false));
});
