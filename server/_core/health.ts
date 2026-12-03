import { getPool } from "../db";
import { evolutionApi } from "../evolution";

export async function getSystemHealth() {
  const started = Date.now();
  const components: Record<string, { status: "ok" | "error"; latencyMs: number; message?: string }> = {};
  try {
    const before = Date.now();
    const pool = await getPool();
    if (!pool) throw new Error("pool indisponível");
    await pool.query("SELECT 1");
    components.database = { status: "ok", latencyMs: Date.now() - before };
  } catch (error) {
    components.database = { status: "error", latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "falha" };
  }
  try {
    const before = Date.now();
    await evolutionApi.connectionState();
    components.evolution = { status: "ok", latencyMs: Date.now() - before };
  } catch (error) {
    components.evolution = { status: "error", latencyMs: Date.now() - started, message: error instanceof Error ? error.message.slice(0, 180) : "falha" };
  }
  return { status: components.database.status === "ok" ? "ok" as const : "unhealthy" as const, timestamp: new Date().toISOString(), uptimeSeconds: Math.round(process.uptime()), latencyMs: Date.now() - started, components };
}
