import type { NextFunction, Request, Response } from "express";
import { authenticateLocal } from "./localAuth";
import { getPool } from "../db";
import { log } from "./logger";

export function auditMutation(req: Request, res: Response, next: NextFunction) {
  const startedAt = Date.now();
  res.on("finish", () => {
    if (req.method !== "POST") return;
    void persist(req, res.statusCode, Date.now() - startedAt);
  });
  next();
}

async function persist(req: Request, statusCode: number, durationMs: number) {
  try {
    const [user, pool] = await Promise.all([authenticateLocal(req), getPool()]);
    if (!pool) return;
    const action = req.originalUrl.split("?")[0].replace(/^\/api\/trpc\/?/, "").slice(0, 240) || "unknown";
    await pool.query(`INSERT INTO crm_audit_log(actor,action,entity_type,details,ip,user_agent)
      VALUES($1,$2,'trpc',$3,$4,$5)`, [user?.email ?? null, action, JSON.stringify({ statusCode, durationMs }), req.ip, req.get("user-agent")?.slice(0, 500) ?? null]);
  } catch (error) { log("warn", "audit.persist_failed", { error }); }
}
