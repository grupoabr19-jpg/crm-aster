import type { Request } from "express";
import { TRPCError } from "@trpc/server";

const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const keyFor = (req: Request, email: string) => `${req.ip}|${email.trim().toLowerCase()}`;

export function assertLoginAllowed(req: Request, email: string, now = Date.now()) {
  const entry = attempts.get(keyFor(req, email));
  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde 15 minutos." });
}
export function recordLoginFailure(req: Request, email: string, now = Date.now()) {
  const key = keyFor(req, email); const current = attempts.get(key);
  attempts.set(key, !current || current.resetAt <= now ? { count: 1, resetAt: now + WINDOW_MS } : { ...current, count: current.count + 1 });
}
export function clearLoginFailures(req: Request, email: string) { attempts.delete(keyFor(req, email)); }
export function resetLoginRateLimitForTests() { attempts.clear(); }
