import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { getDefaultOrganization, getPool } from "./db";
import { ENV } from "./_core/env";
import { hashPassword } from "./_core/localAuth";

type EntityKind = "department" | "channel" | "businessHour" | "tag" | "group";

export class DuplicateUserEmailError extends Error {
  constructor() {
    super("Já existe uma conta com este e-mail.");
    this.name = "DuplicateUserEmailError";
  }
}

const providerDefaults: Record<string, { label: string; baseUrl: string; model: string }> = {
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-20b" },
  deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-5-mini" },
  anthropic: { label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-4-5" },
  google: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.5-flash" },
};

function encryptionKey() {
  const source = process.env.AI_SECRETS_ENCRYPTION_KEY || process.env.SESSION_SECRET;
  if (!source || source.length < 24) throw new Error("Configure AI_SECRETS_ENCRYPTION_KEY com pelo menos 24 caracteres.");
  return createHash("sha256").update(source).digest();
}

function encryptSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex") };
}

function decryptSecret(row: { secret_ciphertext: string; secret_iv: string; secret_tag: string }) {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.secret_iv, "hex"));
  decipher.setAuthTag(Buffer.from(row.secret_tag, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(row.secret_ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export async function serviceAdministrationSnapshot() {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const defaultSchedule = { mon:{enabled:true,start:"08:00",end:"18:00"},tue:{enabled:true,start:"08:00",end:"18:00"},wed:{enabled:true,start:"08:00",end:"18:00"},thu:{enabled:true,start:"08:00",end:"18:00"},fri:{enabled:true,start:"08:00",end:"18:00"},sat:{enabled:false,start:"08:00",end:"12:00"},sun:{enabled:false,start:"08:00",end:"12:00"} };
  await pool.query(`INSERT INTO crm_business_hours(organization_id,name,timezone,schedule) VALUES($1,'Horário comercial','America/Sao_Paulo',$2) ON CONFLICT(organization_id,name) DO NOTHING`, [organization.id, JSON.stringify(defaultSchedule)]);
  if (ENV.evolutionApiUrl && ENV.evolutionApiKey) await pool.query(`INSERT INTO crm_service_channels(organization_id,name,channel_type,provider,external_key,status,department_id,business_hours_id,metadata) SELECT $1,'WhatsApp Grupo ABR','whatsapp','evolution',$2,'online',d.id,h.id,$3::jsonb FROM crm_departments d LEFT JOIN crm_business_hours h ON h.organization_id=$1 AND h.name='Horário comercial' WHERE d.name='Geral' ON CONFLICT(organization_id,name) DO UPDATE SET external_key=excluded.external_key,status='online',updated_at=now()`, [organization.id, ENV.evolutionInstanceName, JSON.stringify({ managedBy: "Evolution API" })]);
  const [users, departments, channels, businessHours, tags, groups, providers] = await Promise.all([
    pool.query(`SELECT id,name,email,role,job_title AS "jobTitle",phone,avatar_url AS "avatarUrl",signature,active,preferences,last_signed_in AS "lastSignedIn" FROM users ORDER BY active DESC,name NULLS LAST,email`),
    pool.query(`SELECT d.id,d.name,d.description,d.color,d.active,d.routing_strategy AS "routingStrategy",COALESCE(json_agg(json_build_object('id',u.id,'name',COALESCE(u.name,u.email),'email',u.email,'role',u.role)) FILTER (WHERE u.id IS NOT NULL),'[]') AS members FROM crm_departments d LEFT JOIN crm_department_members dm ON dm.department_id=d.id LEFT JOIN users u ON u.id=dm.user_id GROUP BY d.id ORDER BY d.active DESC,d.name`),
    pool.query(`SELECT c.id,c.name,c.channel_type AS "channelType",c.provider,c.external_key AS "externalKey",c.phone,c.status,c.department_id AS "departmentId",d.name AS "departmentName",c.business_hours_id AS "businessHoursId",h.name AS "businessHoursName",c.active,c.metadata,c.updated_at AS "updatedAt" FROM crm_service_channels c LEFT JOIN crm_departments d ON d.id=c.department_id LEFT JOIN crm_business_hours h ON h.id=c.business_hours_id WHERE c.organization_id=$1 ORDER BY c.active DESC,c.name`, [organization.id]),
    pool.query(`SELECT id,name,timezone,schedule,holidays,active,updated_at AS "updatedAt" FROM crm_business_hours WHERE organization_id=$1 ORDER BY active DESC,name`, [organization.id]),
    pool.query(`SELECT id,name,color,description,active,created_at AS "createdAt" FROM crm_service_tags WHERE organization_id=$1 ORDER BY active DESC,name`, [organization.id]),
    pool.query(`SELECT g.id,g.name,g.description,g.color,g.active,COALESCE(json_agg(json_build_object('id',u.id,'name',COALESCE(u.name,u.email),'email',u.email)) FILTER (WHERE u.id IS NOT NULL),'[]') AS members FROM crm_service_groups g LEFT JOIN crm_service_group_members gm ON gm.group_id=g.id LEFT JOIN users u ON u.id=gm.user_id WHERE g.organization_id=$1 GROUP BY g.id ORDER BY g.active DESC,g.name`, [organization.id]),
    listAIProviderCredentials(),
  ]);
  return { users: users.rows, departments: departments.rows, channels: channels.rows, businessHours: businessHours.rows, tags: tags.rows, groups: groups.rows, providers };
}

export async function updateAttendantProfile(userId: number, input: { name: string; jobTitle?: string; phone?: string; avatarUrl?: string; signature?: string; preferences?: Record<string, unknown> }) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const result = await pool.query(`UPDATE users SET name=$2,job_title=$3,phone=$4,avatar_url=$5,signature=$6,preferences=coalesce($7::jsonb,preferences),updated_at=now() WHERE id=$1 RETURNING id,name,email,role,job_title AS "jobTitle",phone,avatar_url AS "avatarUrl",signature,preferences`, [userId, input.name.trim(), input.jobTitle?.trim() || null, input.phone?.trim() || null, input.avatarUrl?.trim() || null, input.signature?.trim() || null, input.preferences ? JSON.stringify(input.preferences) : null]);
  if (!result.rows[0]) throw new Error("Atendente não encontrado.");
  return result.rows[0];
}

export async function setAttendantActive(userId: number, active: boolean) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  return (await pool.query(`UPDATE users SET active=$2,updated_at=now() WHERE id=$1 RETURNING id,name,email,role,active`, [userId, active])).rows[0];
}

export async function createAttendantCredentials(input: { name: string; email: string; password: string; role: "admin" | "supervisor" | "operator" }) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const email = input.email.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [email]);
    const existing = await client.query("SELECT id FROM users WHERE lower(email)=$1 LIMIT 1", [email]);
    if (existing.rows[0]) throw new DuplicateUserEmailError();
    const result = await client.query(
      `INSERT INTO users(open_id,name,email,login_method,role,password_hash)
       VALUES($1,$2,$3,'local',$4,$5)
       RETURNING id,name,email,role,active`,
      [`local:${randomUUID()}`, input.name.trim(), email, input.role, hashPassword(input.password)],
    );
    if (!result.rows[0]) throw new Error("Não foi possível criar a conta.");
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function saveServiceEntity(kind: EntityKind, input: Record<string, unknown>) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const id = typeof input.id === "string" && input.id ? input.id : null;
  if (kind === "department") {
    const row = (await pool.query(`INSERT INTO crm_departments(id,name,description,color,active,routing_strategy) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,color=excluded.color,active=excluded.active,routing_strategy=excluded.routing_strategy,updated_at=now() RETURNING id,name,description,color,active,routing_strategy AS "routingStrategy"`, [id, input.name, input.description || null, input.color || "#5278e9", input.active !== false, input.routingStrategy || "manual"])).rows[0];
    await replaceMembers(pool, "crm_department_members", "department_id", row.id, input.memberIds);
    return row;
  }
  if (kind === "channel") return (await pool.query(`INSERT INTO crm_service_channels(id,organization_id,name,channel_type,provider,external_key,phone,status,department_id,business_hours_id,active) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7,$8,$9::uuid,$10::uuid,$11) ON CONFLICT(id) DO UPDATE SET name=excluded.name,channel_type=excluded.channel_type,provider=excluded.provider,external_key=excluded.external_key,phone=excluded.phone,status=excluded.status,department_id=excluded.department_id,business_hours_id=excluded.business_hours_id,active=excluded.active,updated_at=now() RETURNING id,name`, [id, organization.id, input.name, input.channelType || "whatsapp", input.provider || "evolution", input.externalKey || null, input.phone || null, input.status || "offline", input.departmentId || null, input.businessHoursId || null, input.active !== false])).rows[0];
  if (kind === "businessHour") return (await pool.query(`INSERT INTO crm_business_hours(id,organization_id,name,timezone,schedule,active) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,timezone=excluded.timezone,schedule=excluded.schedule,active=excluded.active,updated_at=now() RETURNING id,name`, [id, organization.id, input.name, input.timezone || "America/Sao_Paulo", JSON.stringify(input.schedule || {}), input.active !== false])).rows[0];
  if (kind === "tag") return (await pool.query(`INSERT INTO crm_service_tags(id,organization_id,name,color,description,active) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,description=excluded.description,active=excluded.active,updated_at=now() RETURNING id,name`, [id, organization.id, input.name, input.color || "#5278e9", input.description || null, input.active !== false])).rows[0];
  const row = (await pool.query(`INSERT INTO crm_service_groups(id,organization_id,name,description,color,active) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,color=excluded.color,active=excluded.active,updated_at=now() RETURNING id,name`, [id, organization.id, input.name, input.description || null, input.color || "#253575", input.active !== false])).rows[0];
  await replaceMembers(pool, "crm_service_group_members", "group_id", row.id, input.memberIds);
  return row;
}

async function replaceMembers(pool: any, table: string, foreignKey: string, id: string, raw: unknown) {
  const memberIds = Array.isArray(raw) ? raw.map(Number).filter(Number.isInteger) : [];
  await pool.query(`DELETE FROM ${table} WHERE ${foreignKey}=$1`, [id]);
  for (const memberId of memberIds) await pool.query(`INSERT INTO ${table}(${foreignKey},user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [id, memberId]);
}

export async function deleteServiceEntity(kind: EntityKind, id: string) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  const tables: Record<EntityKind, string> = { department: "crm_departments", channel: "crm_service_channels", businessHour: "crm_business_hours", tag: "crm_service_tags", group: "crm_service_groups" };
  const result = await pool.query(`DELETE FROM ${tables[kind]} WHERE id=$1 RETURNING id`, [id]);
  return { deleted: Boolean(result.rows[0]) };
}

export async function listAIProviderCredentials() {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const result = await pool.query(`SELECT id,provider,label,base_url AS "baseUrl",default_model AS "defaultModel",enabled,last_test_status AS "lastTestStatus",last_test_message AS "lastTestMessage",last_tested_at AS "lastTestedAt",updated_at AS "updatedAt" FROM crm_ai_provider_credentials WHERE organization_id=$1 ORDER BY enabled DESC,provider,label`, [organization.id]);
  return result.rows.map((row: any) => ({ ...row, secretMask: "••••••••••••", configured: true }));
}

export async function saveAIProviderCredential(input: { id?: string; provider: string; label: string; baseUrl?: string; defaultModel?: string; secret?: string; enabled: boolean }, actor: string) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const defaults = providerDefaults[input.provider] || { label: input.provider, baseUrl: "", model: "" };
  if (input.id && !input.secret) {
    return (await pool.query(`UPDATE crm_ai_provider_credentials SET provider=$3,label=$4,base_url=$5,default_model=$6,enabled=$7,updated_at=now() WHERE id=$1 AND organization_id=$2 RETURNING id,provider,label`, [input.id, organization.id, input.provider, input.label.trim(), input.baseUrl?.trim() || defaults.baseUrl, input.defaultModel?.trim() || defaults.model, input.enabled])).rows[0];
  }
  if (!input.secret || input.secret.trim().length < 8) throw new Error("Informe uma chave de API válida.");
  const encrypted = encryptSecret(input.secret.trim());
  return (await pool.query(`INSERT INTO crm_ai_provider_credentials(id,organization_id,provider,label,base_url,default_model,secret_ciphertext,secret_iv,secret_tag,enabled,created_by) VALUES(coalesce($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(id) DO UPDATE SET provider=excluded.provider,label=excluded.label,base_url=excluded.base_url,default_model=excluded.default_model,secret_ciphertext=excluded.secret_ciphertext,secret_iv=excluded.secret_iv,secret_tag=excluded.secret_tag,enabled=excluded.enabled,updated_at=now() RETURNING id,provider,label`, [input.id || null, organization.id, input.provider, input.label.trim() || defaults.label, input.baseUrl?.trim() || defaults.baseUrl, input.defaultModel?.trim() || defaults.model, encrypted.ciphertext, encrypted.iv, encrypted.tag, input.enabled, actor])).rows[0];
}

export async function deleteAIProviderCredential(id: string) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  return { deleted: Boolean((await pool.query(`DELETE FROM crm_ai_provider_credentials WHERE id=$1 RETURNING id`, [id])).rows[0]) };
}

export async function testAIProviderCredential(id: string) {
  const pool = await getPool(); if (!pool) throw new Error("Banco de dados indisponível.");
  const row = (await pool.query(`SELECT * FROM crm_ai_provider_credentials WHERE id=$1`, [id])).rows[0];
  if (!row) throw new Error("Credencial não encontrada.");
  const secret = decryptSecret(row);
  const baseUrl = String(row.base_url || providerDefaults[row.provider]?.baseUrl || "").replace(/\/$/, "");
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 12_000);
  let response: Response;
  try {
    if (row.provider === "google") response = await fetch(`${baseUrl}/models?key=${encodeURIComponent(secret)}`, { signal: controller.signal });
    else if (row.provider === "anthropic") response = await fetch(`${baseUrl}/models`, { headers: { "x-api-key": secret, "anthropic-version": "2023-06-01" }, signal: controller.signal });
    else response = await fetch(`${baseUrl}/models`, { headers: { authorization: `Bearer ${secret}` }, signal: controller.signal });
  } catch (error) {
    response = new Response(error instanceof Error ? error.message : "Falha de conexão", { status: 599 });
  } finally { clearTimeout(timeout); }
  const message = response.ok ? "Conexão validada com sucesso." : `Falha ${response.status}: ${(await response.text()).slice(0, 180)}`;
  await pool.query(`UPDATE crm_ai_provider_credentials SET last_test_status=$2,last_test_message=$3,last_tested_at=now(),updated_at=now() WHERE id=$1`, [id, response.ok ? "success" : "error", message]);
  return { ok: response.ok, status: response.status, message };
}

export async function runtimeAICredential(provider: string) {
  const pool = await getPool(); if (!pool) return null;
  const row = (await pool.query(`SELECT * FROM crm_ai_provider_credentials WHERE provider=$1 AND enabled=true ORDER BY updated_at DESC LIMIT 1`, [provider])).rows[0];
  if (!row) return null;
  return { provider: row.provider, baseUrl: row.base_url, model: row.default_model, apiKey: decryptSecret(row) };
}
