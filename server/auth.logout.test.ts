import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(): { ctx: TrpcContext; clearedCookies: CookieCall[] } {
  const clearedCookies: CookieCall[] = [];

  const user: AuthenticatedUser = {
    id: 1,
    openId: "sample-user",
    email: "sample@example.com",
    name: "Sample User",
    loginMethod: "local",
    passwordHash: null,
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies };
}

describe("auth.logout", () => {
  it("clears the session cookie and reports success", async () => {
    const { ctx, clearedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      secure: true,
      sameSite: "none",
      httpOnly: true,
      path: "/",
    });
  });
});

describe("permissões administrativas", () => {
  it.each(["operator", "supervisor"] as const)("bloqueia ações administrativas para %s", async role => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller({ ...ctx, user: { ...ctx.user!, role } });

    await expect(caller.evolution.instances()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.operations.saveSettings({ key: "seguranca", value: {} })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.crm.spreadsheetImportHistory()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.crm.importSpreadsheetChunk({ runId: "10000000-0000-4000-8000-000000000001", index: 0, rows: [{ rowNumber: 2, values: { code: "1", name: "Teste" } }] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
