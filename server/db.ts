import { and, desc, eq, ilike, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { contacts, importBatches, InsertUser, organizations, productionOrders, users } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;
let _pool: Pool | null = null;
export async function getPool(): Promise<any> { await getDb(); return _pool; }

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
      _db = drizzle(_pool);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.email && (process.env.ADMIN_EMAILS ?? "").split(",").map(email => email.trim().toLowerCase()).includes(user.email.toLowerCase())) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onConflictDoUpdate({
      target: users.openId,
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  return result[0];
}

export async function getDefaultOrganization() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const existing = await db.select().from(organizations).limit(1);
  if (existing[0]) return existing[0];
  const [created] = await db.insert(organizations).values({ name: "Grupo ABR" }).returning();
  return created;
}

export async function listContacts(search?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const org = await getDefaultOrganization();
  const filter = search?.trim();
  return db.select().from(contacts).where(filter
    ? and(eq(contacts.organizationId, org.id), or(
      ilike(contacts.displayName, `%${filter}%`),
      ilike(contacts.legalName, `%${filter}%`),
      ilike(contacts.externalCode, `%${filter}%`),
      ilike(contacts.cnpj, `%${filter.replace(/\D/g, "") || filter}%`),
      ilike(contacts.phone, `%${filter.replace(/\D/g, "") || filter}%`),
      ilike(contacts.city, `%${filter}%`),
    ))
    : eq(contacts.organizationId, org.id)).orderBy(desc(contacts.updatedAt)).limit(500);
}

export async function createContact(input: Omit<typeof contacts.$inferInsert, "organizationId">) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const org = await getDefaultOrganization();
  const [created] = await db.insert(contacts).values({ ...input, organizationId: org.id }).returning();
  return created;
}

export async function importContacts(rows: Array<Record<string, unknown>>, sourceName: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const org = await getDefaultOrganization();
  const [batch] = await db.insert(importBatches).values({ organizationId: org.id, sourceType: "excel", sourceName, totalRows: rows.length }).returning();
  let imported = 0;
  for (const row of rows) {
    const value = (keys: string[]) => keys.map(k => row[k] ?? row[k.toLowerCase()] ?? row[k.toUpperCase()]).find(v => v !== undefined && v !== null && String(v).trim() !== "");
    const name = String(value(["displayName", "nome", "cliente", "razao_social", "empresa"]) ?? "").trim();
    if (!name) continue;
    const code = value(["externalCode", "codigo", "cod_cliente", "id"]);
    await db.insert(contacts).values({ organizationId: org.id, externalCode: code ? String(code).trim() : undefined, displayName: name, city: String(value(["city", "cidade"]) ?? "").trim() || undefined, state: String(value(["state", "uf"]) ?? "").trim().toUpperCase().slice(0, 2) || undefined, phone: String(value(["phone", "telefone", "celular"]) ?? "").trim() || undefined, email: String(value(["email", "e_mail"]) ?? "").trim() || undefined, ownerName: String(value(["ownerName", "responsavel", "vendedor"]) ?? "").trim() || undefined, sourceBatchId: batch.id, rawData: row }).onConflictDoNothing();
    imported++;
  }
  const [updated] = await db.update(importBatches).set({ status: "completed", importedRows: imported, completedAt: new Date() }).where(eq(importBatches.id, batch.id)).returning();
  return updated;
}

export async function importStructuredContacts(rows: Array<Record<string, unknown>>, sourceName: string, connection?: Pick<Pool, "query">) {
  const pool = connection ?? await getPool(); if (!pool) throw new Error("Database is not available");
  const org = await getDefaultOrganization(); const lower = sourceName.toLowerCase();
  const sourceKind = lower.includes("inativ") ? "clientes_inativos" : lower.includes("produ") ? "gestao_producao" : "contatos";
  const value = (row:Record<string,unknown>, keys:string[]) => keys.map(k=>Object.entries(row).find(([header])=>header.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"")===k)?.[1]).find(v=>v!==undefined&&v!==null&&String(v).trim()!=="");
  const normalizePhone=(v:unknown)=>String(v??"").replace(/\D/g,"").trim()||null;
  const normalizeCnpj=(v:unknown)=>String(v??"").replace(/\D/g,"").trim()||null;
  let imported=0,updated=0;
  const rejected: { rowNumber: number; message: string }[] = [];
  for (const [index, row] of rows.entries()) {
    const displayName=String(value(row,["nome","cliente","razaosocial","nomefantasia","empresa"])??"").trim();
    const rowNumber = Number((row as { __rowNum__?: number }).__rowNum__ ?? index + 1) + 1;
    if (!displayName) {
      rejected.push({ rowNumber, message: "Nome do cliente ausente." });
      continue;
    }
    const legalName=String(value(row,["razaosocial","razaosocialcompleta"])??displayName).trim(); const cnpj=normalizeCnpj(value(row,["cnpj","documento","cpfcnpj"])); const phone=normalizePhone(value(row,["telefone","celular","whatsapp","fone"])); const email=String(value(row,["email","e-mail","correioeletronico"])??"").trim()||null; const city=String(value(row,["cidade","municipio"])??"").trim()||null; const state=String(value(row,["uf","estado"])??"").trim().toUpperCase().slice(0,2)||null; const code=String(value(row,["codigo","codigocliente","id","codigoerp"])??"").trim()||null; const owner=String(value(row,["vendedor","responsavel","consultor","vendedorresponsavel"])??"").trim()||null; const purchase=value(row,["ultimacompra","datacompra","dataultimacompra","ultimopedido"]); const date=purchase?new Date(String(purchase)):null; const validDate=date&& !Number.isNaN(date.getTime())?date:null;
    const existing = await pool.query(
      `WITH candidates AS (
         SELECT id,
                NULLIF(regexp_replace(COALESCE(cnpj, ''), '[^0-9]', '', 'g'), '') AS document,
                (($3 IS NOT NULL AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = $3)
                 OR ($4 IS NOT NULL AND lower(trim(email)) = lower($4))
                 OR ($5 IS NOT NULL AND external_code = $5)) AS auxiliary_match
         FROM contacts WHERE organization_id = $1
       ), exact AS (
         SELECT id FROM candidates WHERE document = $2
       )
       SELECT id FROM exact
       UNION ALL
       SELECT id FROM candidates
       WHERE auxiliary_match AND ($2 IS NULL OR document IS NULL)
         AND NOT EXISTS (SELECT 1 FROM exact)
       LIMIT 2`,
      [org.id, cnpj, phone, email, code],
    );
    if (existing.rows.length > 1) {
      rejected.push({ rowNumber, message: "Identificadores correspondem a mais de um cliente." });
      continue;
    }
    if(existing.rows[0]){await pool.query(`UPDATE contacts SET external_code=COALESCE($2,external_code),display_name=COALESCE(NULLIF($3,''),display_name),legal_name=COALESCE(NULLIF($4,''),legal_name),cnpj=COALESCE($5,cnpj),phone=COALESCE($6,phone),email=COALESCE($7,email),city=COALESCE($8,city),state=COALESCE($9,state),owner_name=COALESCE($10,owner_name),last_purchase_at=COALESCE($11,last_purchase_at),inactive_since=CASE WHEN $12='clientes_inativos' THEN COALESCE($11,inactive_since) ELSE inactive_since END,source_kind=$12,raw_data=$13,updated_at=NOW() WHERE id=$1`,[existing.rows[0].id,code,displayName,legalName,cnpj,phone,email,city,state,owner,validDate,sourceKind,JSON.stringify(row)]);updated++;}
    else{await pool.query(`INSERT INTO contacts(organization_id,external_code,display_name,legal_name,cnpj,phone,email,city,state,owner_name,last_purchase_at,inactive_since,source_kind,raw_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CASE WHEN $12='clientes_inativos' THEN $11 ELSE NULL END,$12,$13)`,[org.id,code,displayName,legalName,cnpj,phone,email,city,state,owner,validDate,sourceKind,JSON.stringify(row)]);imported++;}
  }
  return {sourceKind,total:rows.length,imported,updated,importedRows:imported+updated,rejected};
}

export async function importProductionOrders(rows:Array<Record<string,unknown>>, sourceName:string,connection?:Pick<Pool, "query">){const pool=connection??await getPool();if(!pool)throw new Error("Database is not available");const org=await getDefaultOrganization();const value=(row:Record<string,unknown>,keys:string[])=>keys.map(k=>Object.entries(row).find(([h])=>h.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"")===k)?.[1]).find(v=>v!==undefined&&v!==null&&String(v).trim()!=="");let imported=0,updated=0;for(const row of rows){const number=String(value(row,["numero dos pedido","numeropedido","pedido","ordem","ordemproducao","codigo"])??"").trim();const customer=String(value(row,["cliente","nome","razaosocial","empresa"])??"").trim();if(!number||!customer)continue;const orderDate=value(row,["datapedido","datavenda","data","emissao"]);const r=await pool.query(`INSERT INTO production_orders(organization_id,order_number,order_date,channel,seller_name,region_name,unit_name,customer_name,city,state,raw_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(organization_id,order_number) DO UPDATE SET order_date=COALESCE(EXCLUDED.order_date,production_orders.order_date),seller_name=COALESCE(EXCLUDED.seller_name,production_orders.seller_name),customer_name=EXCLUDED.customer_name,raw_data=EXCLUDED.raw_data RETURNING (xmax=0) AS inserted`,[org.id,number,orderDate?new Date(String(orderDate)):null,String(value(row,["canal","origem"])??"")||null,String(value(row,["vendedor","responsavel"])??"")||null,String(value(row,["regiao","regiao comercial"])??"")||null,String(value(row,["unidade","filial"])??"")||null,customer,String(value(row,["cidade","municipio"])??"")||null,String(value(row,["uf","estado"])??"").slice(0,2)||null,JSON.stringify(row)]);if(r.rows[0]?.inserted)imported++;else updated++;}return {sourceName,total:rows.length,imported,updated,importedRows:imported+updated}}
