import { describe, expect, it } from "vitest";
import { isOutsideTimeWindow } from "./aiStudio";

describe("out-of-hours trigger window", () => {
  it("uses inclusive opening and closing times", () => {
    expect(isOutsideTimeWindow("07:23", "07:24", "17:00")).toBe(true);
    expect(isOutsideTimeWindow("07:24", "07:24", "17:00")).toBe(false);
    expect(isOutsideTimeWindow("17:00", "07:24", "17:00")).toBe(false);
    expect(isOutsideTimeWindow("17:01", "07:24", "17:00")).toBe(true);
  });

  it("rejects invalid and overnight ranges", () => {
    expect(() => isOutsideTimeWindow("09:00", "17:00", "07:24")).toThrow(
      "Horário de atendimento inválido."
    );
    expect(() => isOutsideTimeWindow("24:00", "07:24", "17:00")).toThrow(
      "Horário de atendimento inválido."
    );
  });
});
