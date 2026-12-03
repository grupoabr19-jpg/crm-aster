import { beforeEach, describe, expect, it } from "vitest";
import { assertLoginAllowed, recordLoginFailure, resetLoginRateLimitForTests } from "./_core/loginRateLimit";

const req = { ip: "127.0.0.1" } as any;
beforeEach(resetLoginRateLimitForTests);

describe("login rate limit", () => {
  it("bloqueia após oito falhas na janela", () => {
    for (let index = 0; index < 8; index++) recordLoginFailure(req, "admin@grupoabr.com.br", 1000);
    expect(() => assertLoginAllowed(req, "admin@grupoabr.com.br", 2000)).toThrow("Muitas tentativas");
  });
  it("libera após expirar a janela", () => {
    for (let index = 0; index < 8; index++) recordLoginFailure(req, "admin@grupoabr.com.br", 1000);
    expect(() => assertLoginAllowed(req, "admin@grupoabr.com.br", 1000 + 16 * 60 * 1000)).not.toThrow();
  });
});
