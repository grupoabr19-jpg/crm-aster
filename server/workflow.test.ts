import { describe, expect, it } from "vitest";
import { canManageAll } from "./workflow";

describe("conversation transfer permissions", () => {
  it.each(["admin", "supervisor"])("permite gestão global para %s", role => expect(canManageAll({ role })).toBe(true));
  it.each(["operator", "user", null])("restringe gestão global para %s", role => expect(canManageAll({ role })).toBe(false));
});
