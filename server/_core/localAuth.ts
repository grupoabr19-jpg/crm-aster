import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { parse } from "cookie";
import type { Request, Response } from "express";
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { getSessionCookieOptions } from "./cookies";
import { getUserByEmail, getUserByOpenId } from "../db";

const secret = () => {
  const value = process.env.SESSION_SECRET || "";
  if (process.env.NODE_ENV === "production" && value.length < 32) throw new Error("SESSION_SECRET deve possuir pelo menos 32 caracteres em produção");
  return value || "development-only-session-secret";
};
const sign = (value: string) => createHmac("sha256", secret()).update(value).digest("base64url");
export const hashPassword = (password: string) => { const salt = randomBytes(16).toString("hex"); return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`; };
export const verifyPassword = (password: string, encoded?: string | null) => { if (!encoded?.startsWith("scrypt$")) return false; const [, salt, expected] = encoded.split("$"); const actual = scryptSync(password, salt, 64); return timingSafeEqual(actual, Buffer.from(expected, "hex")); };
export const createLocalToken = (openId: string) => { const payload = Buffer.from(JSON.stringify({ openId, exp: Date.now() + ONE_YEAR_MS })).toString("base64url"); return `${payload}.${sign(payload)}`; };
export const readLocalToken = async (token?: string) => { if (!token) return null; const [payload, signature] = token.split("."); if (!payload || !signature) return null; const expected=Buffer.from(sign(payload));const supplied=Buffer.from(signature);if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))return null; try { const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { openId: string; exp: number }; if (data.exp < Date.now()) return null; return (await getUserByOpenId(data.openId)) ?? null; } catch { return null; } };
export async function authenticateLocal(req: Request) { return readLocalToken(parse(req.headers.cookie ?? "")[COOKIE_NAME] ?? req.headers.authorization?.replace(/^Bearer\s+/i, "")); }
export function setLocalSession(res: Response, req: Request, openId: string) { res.cookie(COOKIE_NAME, createLocalToken(openId), { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS }); }
