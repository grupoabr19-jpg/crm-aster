import { randomUUID } from "node:crypto";
import { ENV } from "./_core/env";
import { getPool } from "./db";
import { EvolutionApiError, evolutionApi } from "./evolution";
import { log } from "./_core/logger";

export type UserEvolutionInstance = {
  userId: number;
  instanceName: string;
  email?: string | null;
};

function instanceNameFrom(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  const instance = record.instance && typeof record.instance === "object"
    ? record.instance as Record<string, unknown>
    : {};
  const name = record.name ?? record.instanceName ?? instance.instanceName ?? instance.name;
  return typeof name === "string" ? name : "";
}

export async function getUserEvolutionInstance(userId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT user_id AS "userId",instance_name AS "instanceName"
     FROM crm_evolution_user_instances WHERE user_id=$1`,
    [userId]
  );
  return result.rows[0] as UserEvolutionInstance | undefined;
}

export async function ensureUserEvolutionInstance(userId: number) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const existing = await getUserEvolutionInstance(userId);
  if (existing) return existing;

  const remoteInstances = await evolutionApi.listInstances();
  const remoteNames = new Set(remoteInstances.map(instanceNameFrom));
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = `crm-${randomUUID().replace(/-/g, "")}`;
    if (remoteNames.has(candidate)) continue;
    const inserted = await pool.query(
      `INSERT INTO crm_evolution_user_instances(user_id,instance_name)
       VALUES($1,$2) ON CONFLICT DO NOTHING
       RETURNING user_id AS "userId",instance_name AS "instanceName"`,
      [userId, candidate]
    );
    if (inserted.rows[0]) return inserted.rows[0] as UserEvolutionInstance;
    const concurrent = await getUserEvolutionInstance(userId);
    if (concurrent) return concurrent;
  }
  throw new Error("Não foi possível reservar um nome exclusivo para sua instância Evolution.");
}

function webhookUrl() {
  if (!ENV.frontendUrl) throw new Error("FRONTEND_URL não está configurada.");
  if (!ENV.evolutionWebhookToken) throw new Error("EVOLUTION_WEBHOOK_TOKEN não está configurado.");
  const url = new URL("/api/webhooks/evolution", ENV.frontendUrl);
  url.searchParams.set("token", ENV.evolutionWebhookToken);
  return url.toString();
}

export async function connectUserEvolutionInstance(userId: number) {
  const instance = await ensureUserEvolutionInstance(userId);
  const remoteInstances = await evolutionApi.listInstances();
  if (!remoteInstances.some(item => instanceNameFrom(item) === instance.instanceName)) {
    try {
      await evolutionApi.createInstance(instance.instanceName);
    } catch (error) {
      if (!(error instanceof EvolutionApiError) || error.status !== 409) throw error;
      const afterConflict = await evolutionApi.listInstances();
      if (!afterConflict.some(item => instanceNameFrom(item) === instance.instanceName)) throw error;
    }
  }
  await evolutionApi.enableGroupMessages(instance.instanceName);
  await evolutionApi.setWebhook(instance.instanceName, webhookUrl());
  return evolutionApi.connectInstance(instance.instanceName);
}

export async function syncUserEvolutionWebhook(userId: number) {
  const instance = await getUserEvolutionInstance(userId);
  if (!instance) throw new Error("Este usuário ainda não possui uma instância Evolution.");
  await evolutionApi.enableGroupMessages(instance.instanceName);
  await evolutionApi.setWebhook(instance.instanceName, webhookUrl());
  return { instanceName: instance.instanceName, configured: true };
}

export async function syncAllUserEvolutionInstances() {
  const pool = await getPool();
  if (!pool) return { configured: 0, failed: 0 };
  const instances = (await pool.query(`SELECT instance_name AS "instanceName" FROM crm_evolution_user_instances ORDER BY instance_name`)).rows as Array<{ instanceName: string }>;
  const remoteNames = new Set((await evolutionApi.listInstances()).map(instanceNameFrom));
  let configured = 0;
  let failed = 0;
  for (const instance of instances) {
    if (!remoteNames.has(instance.instanceName)) continue;
    try {
      await evolutionApi.enableGroupMessages(instance.instanceName);
      await evolutionApi.setWebhook(instance.instanceName, webhookUrl());
      configured++;
    } catch (error) {
      failed++;
      log("error", "evolution.instance_startup_sync_failed", { instanceName: instance.instanceName, error });
    }
  }
  return { configured, failed };
}

export async function getUserEvolutionConnection(userId: number) {
  const instance = await getUserEvolutionInstance(userId);
  const remoteInstances = await evolutionApi.listInstances();
  if (!instance) return { instanceName: null, exists: false, state: null };
  const exists = remoteInstances.some(item => instanceNameFrom(item) === instance.instanceName);
  return {
    instanceName: instance.instanceName,
    exists,
    state: exists ? await evolutionApi.connectionState(instance.instanceName) : null,
  };
}

export async function deleteUserEvolutionInstance(userId: number) {
  const instance = await getUserEvolutionInstance(userId);
  if (!instance) throw new Error("Este usuário ainda não possui uma instância Evolution.");
  return evolutionApi.deleteInstance(instance.instanceName);
}

export async function getEvolutionInstanceForOwner(ownerName: string | null | undefined) {
  const normalized = ownerName?.trim();
  if (!normalized) return undefined;
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT i.user_id AS "userId",i.instance_name AS "instanceName",u.email
     FROM users u
     JOIN crm_evolution_user_instances i ON i.user_id=u.id
     WHERE lower(coalesce(u.email,''))=lower($1) OR lower(coalesce(u.name,''))=lower($1)
     ORDER BY i.user_id LIMIT 2`,
    [normalized]
  );
  if (result.rows.length > 1) {
    throw new Error(`O responsável "${normalized}" corresponde a mais de um usuário; envio bloqueado.`);
  }
  return result.rows[0] as UserEvolutionInstance | undefined;
}
