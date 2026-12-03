import { describe, expect, it } from "vitest";
import { normalizeReportDays } from "./reports";

describe("report periods", () => {
  it.each([7, 30, 90, 365])("aceita %s dias", days => expect(normalizeReportDays(days)).toBe(days));
  it.each([0, 12, 999, Number.NaN])("normaliza %s para 30 dias", days => expect(normalizeReportDays(days)).toBe(30));
});
