import { getPool } from "./db";
import { evolutionApi } from "./evolution";
import { getUserEvolutionInstance } from "./evolutionInstances";

type CachedContact = {
  id: string;
  phone: string;
  name: string | null;
  isBusiness: boolean;
};

const CONTACT_STATS_SQL = `
  WITH phones AS (
    SELECT DISTINCT unnest($1::text[]) AS phone
  ),
  matching_contacts AS (
    SELECT p.phone,ct.id AS contact_id
    FROM phones p JOIN contacts ct
      ON regexp_replace(coalesce(ct.phone,''),'\\D','','g')=p.phone
  ),
  conversation_stats AS (
    SELECT p.phone,count(c.id)::int AS conversations
    FROM phones p LEFT JOIN crm_conversations c
      ON regexp_replace(coalesce(c.phone,''),'\\D','','g')=p.phone
    GROUP BY p.phone
  ),
  opportunity_stats AS (
    SELECT mc.phone,count(o.id)::int AS opportunities
    FROM matching_contacts mc JOIN crm_opportunities o ON o.contact_id=mc.contact_id
    GROUP BY mc.phone
  ),
  revenue_stats AS (
    SELECT mc.phone,coalesce(sum(
      CASE
        WHEN cleaned.amount ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN cleaned.amount::numeric
        WHEN cleaned.amount ~ '^-?[0-9]{1,3}(\\.[0-9]{3})+,[0-9]+$' THEN replace(replace(cleaned.amount,'.',''),',','.')::numeric
        WHEN cleaned.amount ~ '^-?[0-9]+,[0-9]+$' THEN replace(cleaned.amount,',','.')::numeric
        ELSE 0
      END
    ),0) AS revenue
    FROM matching_contacts mc
    JOIN production_import_lines l ON l.contact_id=mc.contact_id
    CROSS JOIN LATERAL (SELECT regexp_replace(coalesce(l.record_data->>'amount',''),'[^0-9,.-]','','g') AS amount) cleaned
    GROUP BY mc.phone
  ),
  ordered_purchases AS (
    SELECT mc.phone,po.order_date,
      lag(po.order_date) OVER (PARTITION BY mc.phone ORDER BY po.order_date) AS previous_order_date
    FROM matching_contacts mc JOIN production_orders po ON po.contact_id=mc.contact_id
    WHERE po.order_date IS NOT NULL
  ),
  purchase_stats AS (
    SELECT phone,max(order_date) AS last_purchase,
      round(avg((order_date-previous_order_date)::numeric) FILTER (WHERE previous_order_date IS NOT NULL),1) AS avg_purchase_interval
    FROM ordered_purchases GROUP BY phone
  ),
  ranked_products AS (
    SELECT mc.phone,
      coalesce(nullif(l.record_data->>'item',''),nullif(l.record_data->>'product',''),nullif(l.record_data->>'description','')) AS product,
      count(*)::int AS uses
    FROM matching_contacts mc JOIN production_import_lines l ON l.contact_id=mc.contact_id
    GROUP BY mc.phone,coalesce(nullif(l.record_data->>'item',''),nullif(l.record_data->>'product',''),nullif(l.record_data->>'description',''))
    HAVING coalesce(nullif(l.record_data->>'item',''),nullif(l.record_data->>'product',''),nullif(l.record_data->>'description','')) IS NOT NULL
  ),
  top_products AS (
    SELECT phone,string_agg(product,' · ' ORDER BY uses DESC,product) AS top_products
    FROM (
      SELECT phone,product,uses,row_number() OVER (PARTITION BY phone ORDER BY uses DESC,product) AS position
      FROM ranked_products
    ) ranked WHERE position<=3 GROUP BY phone
  )
  SELECT p.phone,coalesce(cs.conversations,0) AS conversations,
    coalesce(os.opportunities,0) AS opportunities,coalesce(rs.revenue,0) AS revenue,
    ps.last_purchase AS "lastPurchase",ps.avg_purchase_interval AS "averagePurchaseInterval",
    tp.top_products AS "topProducts"
  FROM phones p
  LEFT JOIN conversation_stats cs USING(phone)
  LEFT JOIN opportunity_stats os USING(phone)
  LEFT JOIN revenue_stats rs USING(phone)
  LEFT JOIN purchase_stats ps USING(phone)
  LEFT JOIN top_products tp USING(phone)`;

function parseRemoteContacts(value: unknown): Record<string, any>[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray((value as any).data))
    return (value as any).data;
  throw new Error("A Evolution retornou um formato inválido ao sincronizar contatos.");
}

function normalizeRemoteContact(row: Record<string, any>) {
  const externalId = String(row.id ?? row.remoteJid ?? row.jid ?? "").trim();
  const phone = externalId.replace(/@.*$/, "").replace(/\D/g, "");
  if (!externalId || phone.length < 7 || externalId.endsWith("@g.us")) return null;
  return {
    externalId,
    phone,
    name: row.name ?? row.pushName ?? row.notify ?? row.verifiedName ?? null,
    isBusiness: Boolean(row.isBusiness),
    raw: JSON.stringify(row),
  };
}

async function runInitialSync(pool: NonNullable<Awaited<ReturnType<typeof getPool>>>, instanceName: string) {
  const lock = await pool.connect();
  const lockKey = `evolution-contacts-initial:${instanceName}`;
  try {
    await lock.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [lockKey]);
    const state = await lock.query(
      `SELECT initial_sync_completed_at FROM crm_evolution_contact_sync_state WHERE evolution_instance_name=$1`,
      [instanceName],
    );
    if (state.rows[0]?.initial_sync_completed_at) return;

    const remote = parseRemoteContacts(await evolutionApi.fetchContacts(instanceName));
    const normalized = remote.map(normalizeRemoteContact).filter(Boolean) as NonNullable<ReturnType<typeof normalizeRemoteContact>>[];
    for (let offset = 0; offset < normalized.length; offset += 500) {
      const batch = normalized.slice(offset, offset + 500);
      const values: unknown[] = [];
      const tuples = batch.map((contact, index) => {
        const base = index * 6;
        values.push(instanceName, contact.externalId, contact.phone, contact.name, contact.isBusiness, contact.raw);
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6}::jsonb,now())`;
      });
      await lock.query(
        `INSERT INTO crm_evolution_contacts(evolution_instance_name,external_id,phone,display_name,is_business,raw_data,last_seen_at)
         VALUES ${tuples.join(",")}
         ON CONFLICT(evolution_instance_name,external_id) DO UPDATE SET
           phone=excluded.phone,display_name=coalesce(nullif(excluded.display_name,''),crm_evolution_contacts.display_name),
           is_business=excluded.is_business,raw_data=excluded.raw_data,last_seen_at=excluded.last_seen_at`,
        values,
      );
    }
    await lock.query(
      `INSERT INTO crm_evolution_contact_sync_state(evolution_instance_name,initial_sync_completed_at,updated_at)
       VALUES($1,now(),now()) ON CONFLICT(evolution_instance_name) DO UPDATE SET
         initial_sync_completed_at=coalesce(crm_evolution_contact_sync_state.initial_sync_completed_at,excluded.initial_sync_completed_at),updated_at=now()`,
      [instanceName],
    );
  } finally {
    await lock.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [lockKey]).catch(() => undefined);
    lock.release();
  }
}

export async function listWhatsAppContacts(userId: number, since?: string | null) {
  const instance = await getUserEvolutionInstance(userId);
  if (!instance) return { configured: false, instanceName: null, full: true, cursor: null, contacts: [] };
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");

  const state = await pool.query(
    `SELECT initial_sync_completed_at FROM crm_evolution_contact_sync_state WHERE evolution_instance_name=$1`,
    [instance.instanceName],
  );
  if (!state.rows[0]?.initial_sync_completed_at) {
    await runInitialSync(pool, instance.instanceName);
  }

  const cached = await pool.query(
    `WITH latest AS (
       SELECT to_char(max(last_seen_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor
       FROM crm_evolution_contacts WHERE evolution_instance_name=$1
     ), changed AS (
       SELECT external_id AS id,phone,display_name AS name,is_business AS "isBusiness"
       FROM crm_evolution_contacts
       WHERE evolution_instance_name=$1 AND ($2::timestamptz IS NULL OR last_seen_at>$2::timestamptz)
     )
     SELECT changed.id,changed.phone,changed.name,changed."isBusiness",latest.cursor
     FROM latest LEFT JOIN changed ON true ORDER BY changed.name NULLS LAST,changed.phone`,
    [instance.instanceName, since || null],
  );
  const rows: CachedContact[] = cached.rows.filter((row: any) => row.id);
  const cursor = cached.rows[0]?.cursor ?? null;
  const phones = [...new Set(rows.map(row => row.phone.replace(/\D/g, "")).filter(phone => phone.length >= 7))];
  const statRows = phones.length ? (await pool.query(CONTACT_STATS_SQL, [phones])).rows : [];
  const statsByPhone = new Map(statRows.map((row: any) => [row.phone, row]));
  const contacts = rows.map(row => {
    const phone = row.phone.replace(/@.*$/, "");
    const stats: any = statsByPhone.get(phone.replace(/\D/g, "")) || {};
    const interval = Number(stats.averagePurchaseInterval || 0);
    const lastPurchase = stats.lastPurchase ? new Date(stats.lastPurchase) : null;
    const nextPurchase = lastPurchase && interval > 0 ? new Date(lastPurchase.getTime() + interval * 86400000) : null;
    return {
      id: row.id,
      name: row.name || row.phone,
      phone,
      isBusiness: row.isBusiness,
      indicators: {
        conversations: Number(stats.conversations || 0),
        opportunities: Number(stats.opportunities || 0),
        revenue: Number(stats.revenue || 0),
        lastPurchase: stats.lastPurchase || null,
        averagePurchaseInterval: interval || null,
        nextPurchase: nextPurchase?.toISOString() || null,
        followUpAlert: Boolean(nextPurchase && nextPurchase.getTime() <= Date.now() + 14 * 86400000),
        topProducts: stats.topProducts || null,
      },
    };
  });
  return { configured: true, instanceName: instance.instanceName, full: !since, cursor, contacts };
}
