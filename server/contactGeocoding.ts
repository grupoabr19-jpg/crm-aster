import municipalities from "../Radar comercial/data/municipios.json";
import { getDefaultOrganization, getPool } from "./db";

type Connection = { query: (...args: any[]) => Promise<any> };

export type AddressGeocodingResult = {
  candidates: number;
  processed: number;
  updated: number;
  failed: number;
  remaining: number;
};

type GeoapifyBatchItem = {
  text: string;
  contactIds: string[];
  postalCode: string;
  city: string;
  state: string;
  hasHouseNumber: boolean;
};
type GeoapifyBatchState = { jobId: string; items: GeoapifyBatchItem[]; submittedAt: string };
type GeoapifyResult = {
  query?: { text?: string; parsed?: { housenumber?: string } };
  country_code?: string;
  postcode?: string;
  city?: string;
  state_code?: string;
  housenumber?: string;
  result_type?: string;
  rank?: { confidence?: number; match_type?: string };
  lat?: number;
  lon?: number;
};

const GEOAPIFY_BATCH_SETTING = "radar_geoapify_address_batch";
const GEOAPIFY_DAILY_SETTING = "radar_geoapify_daily_usage";
const geoapifyKey = () => process.env.GEOAPIFY_API_KEY?.trim() || "";
const normalizeText = (value: unknown) => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function readGeoapifyBatch(connection: Connection, organizationId: string): Promise<GeoapifyBatchState | null> {
  const { rows } = await connection.query(
    "SELECT setting_value FROM crm_settings WHERE organization_id=$1 AND setting_key=$2 LIMIT 1",
    [organizationId, GEOAPIFY_BATCH_SETTING],
  );
  const value = rows[0]?.setting_value;
  if (!value || typeof value !== "object" || typeof value.jobId !== "string" || !Array.isArray(value.items)) return null;
  return value as GeoapifyBatchState;
}

async function saveGeoapifyBatch(connection: Connection, organizationId: string, state: GeoapifyBatchState | null) {
  if (!state) {
    await connection.query("DELETE FROM crm_settings WHERE organization_id=$1 AND setting_key=$2", [organizationId, GEOAPIFY_BATCH_SETTING]);
    return;
  }
  await connection.query(
    `INSERT INTO crm_settings(organization_id,setting_key,setting_value)
     VALUES($1,$2,$3::jsonb)
     ON CONFLICT(organization_id,setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`,
    [organizationId, GEOAPIFY_BATCH_SETTING, JSON.stringify(state)],
  );
}

async function getGeoapifyDailyUsage(connection: Connection, organizationId: string) {
  const { rows } = await connection.query("SELECT setting_value FROM crm_settings WHERE organization_id=$1 AND setting_key=$2 LIMIT 1", [organizationId, GEOAPIFY_DAILY_SETTING]);
  const value = rows[0]?.setting_value;
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return value?.day === day ? Number(value.count) || 0 : 0;
}

async function addGeoapifyDailyUsage(connection: Connection, organizationId: string, amount: number) {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  await connection.query(
    `INSERT INTO crm_settings(organization_id,setting_key,setting_value)
     VALUES($1,$2,jsonb_build_object('day',$3::text,'count',$4::int))
     ON CONFLICT(organization_id,setting_key) DO UPDATE SET setting_value=CASE
       WHEN crm_settings.setting_value->>'day'=$3 THEN jsonb_set(crm_settings.setting_value,'{count}',to_jsonb(coalesce((crm_settings.setting_value->>'count')::int,0)+$4::int))
       ELSE jsonb_build_object('day',$3::text,'count',$4::int) END,updated_at=now()`,
    [organizationId, GEOAPIFY_DAILY_SETTING, day, amount],
  );
}

async function submitGeoapifyBatch(connection: Connection, organizationId: string): Promise<{ jobId: string; submitted: number } | null> {
  const key = geoapifyKey();
  if (!key) return null;
  const usedToday = await getGeoapifyDailyUsage(connection, organizationId);
  const dailyBudget = Math.max(1, Math.min(2500, Number(process.env.GEOAPIFY_DAILY_BUDGET || 2000)));
  if (usedToday >= dailyBudget) return null;
  const { rows } = await connection.query(
    `SELECT id,address,city,state,postal_code,raw_data->'geocoding'->>'accuracy' AS accuracy
     FROM contacts
     WHERE organization_id=$1 AND nullif(trim(address),'') IS NOT NULL
       AND nullif(trim(city),'') IS NOT NULL AND state ~ '^[A-Za-z]{2}$'
       AND length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
       AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('address','rooftop','street')
       AND CASE WHEN jsonb_typeof(raw_data->'geocoding'->'geoapifyRetryAfterEpoch')='number' THEN (raw_data->'geocoding'->>'geoapifyRetryAfterEpoch')::numeric ELSE 0 END <= extract(epoch FROM now())
     ORDER BY CASE WHEN address ~ '[0-9]' THEN 0 ELSE 1 END, updated_at, id
     LIMIT 10000`, [organizationId],
  );
  const grouped = new Map<string, GeoapifyBatchItem>();
  for (const row of rows as Array<{ id: string; address: string; city: string; state: string; postal_code: string; accuracy?: string }>) {
    const postalCode = String(row.postal_code).replace(/\D/g, "");
    const city = String(row.city).trim();
    const state = String(row.state).trim().toUpperCase();
    const address = String(row.address).trim();
    const text = [address, city, state, postalCode, "Brasil"].filter(Boolean).join(", ");
    const identity = normalizeText(text);
    if (!identity) continue;
    const existing = grouped.get(identity);
    if (existing) existing.contactIds.push(row.id);
    else grouped.set(identity, { text, contactIds: [row.id], postalCode, city, state, hasHouseNumber: /\d/.test(address) });
  }
  const items = [...grouped.values()].slice(0, Math.min(1000, dailyBudget - usedToday));
  if (!items.length) return null;

  const url = new URL("https://api.geoapify.com/v1/batch/geocode/search");
  url.searchParams.set("apiKey", key);
  url.searchParams.set("lang", "pt");
  url.searchParams.set("countrycodes", "br");
  const response = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(items.map(item => item.text)), signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Geoapify batch submit failed (${response.status})`);
  const body = await response.json() as { id?: string; status?: string } | GeoapifyResult[];
  await addGeoapifyDailyUsage(connection, organizationId, items.length);
  if (Array.isArray(body)) {
    await applyGeoapifyResults(connection, organizationId, items, body);
    return { jobId: "completed", submitted: items.length };
  }
  if (!body.id) throw new Error("Geoapify did not return a batch job id");
  await saveGeoapifyBatch(connection, organizationId, { jobId: body.id, items, submittedAt: new Date().toISOString() });
  return { jobId: body.id, submitted: items.length };
}

async function applyGeoapifyResults(connection: Connection, organizationId: string, items: GeoapifyBatchItem[], results: GeoapifyResult[]) {
  let updated = 0;
  let rejected = 0;
  const markRejected = (contactIds: string[]) => connection.query(
    `UPDATE contacts SET raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{geocoding}',
       coalesce(raw_data->'geocoding','{}'::jsonb)||jsonb_build_object('geoapifyAttemptAt',now(),'geoapifyRetryAfterEpoch',extract(epoch FROM now())+2592000),true)
     WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('address','rooftop')`,
    [organizationId, contactIds],
  );
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const result = results[index];
    const latitude = Number(result?.lat), longitude = Number(result?.lon);
    const resultCity = normalizeText(result?.city);
    const expectedCity = normalizeText(item.city);
    const stateMatches = !result?.state_code || normalizeText(result.state_code) === normalizeText(item.state);
    const postalMatches = !result?.postcode || String(result.postcode).replace(/\D/g, "") === item.postalCode;
    const cityMatches = !resultCity || resultCity === expectedCity;
    const validCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
    const countryMatches = result?.country_code === "br";
    const acceptedType = ["building", "street", "amenity"].includes(String(result?.result_type));
    if (!result || !validCoordinates || !countryMatches || !stateMatches || !postalMatches || !cityMatches || !acceptedType) {
      rejected += 1;
      await markRejected(item.contactIds);
      continue;
    }
    const expectedNumber = item.text.match(/(?:^|\s)(\d{1,6})(?=\D|$)/)?.[1];
    const matchedNumber = result.housenumber ?? result.query?.parsed?.housenumber;
    const houseMatches = !item.hasHouseNumber || !expectedNumber || (!!matchedNumber && normalizeText(matchedNumber) === normalizeText(expectedNumber));
    if (result.result_type === "building" && !houseMatches) { rejected += 1; await markRejected(item.contactIds); continue; }
    const exactBuilding = result.result_type === "building" && houseMatches && result.rank?.match_type === "full_match" && Number(result.rank?.confidence ?? 0) >= 0.8;
    const accuracy = exactBuilding ? "rooftop" : result.result_type === "street" ? "street" : "address";
    const metadata = JSON.stringify({ accuracy, provider: "Geoapify", matchedAddress: result.query?.text ?? item.text, geocodedAt: new Date().toISOString(), attemptAt: new Date().toISOString() });
    const { rowCount } = await connection.query(
      `UPDATE contacts SET latitude=$3,longitude=$4,
         raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{geocoding}',
           coalesce(raw_data->'geocoding','{}'::jsonb)||$5::jsonb,true),updated_at=now()
       WHERE organization_id=$1 AND id=ANY($2::uuid[])
         AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('address','rooftop')`,
      [organizationId, item.contactIds, latitude, longitude, metadata],
    );
    updated += rowCount ?? 0;
  }
  return { updated, rejected };
}

/** Advance one persisted Geoapify batch, or submit the next <=1,000 unique addresses. */
export async function geocodeContactAddressesWithGeoapify(connection: Connection, organizationId: string) {
  if (!geoapifyKey()) return { configured: false, state: "disabled", submitted: 0, updated: 0, rejected: 0 };
  const active = await readGeoapifyBatch(connection, organizationId);
  if (active) {
    const url = new URL("https://api.geoapify.com/v1/batch/geocode/search");
    url.searchParams.set("id", active.jobId); url.searchParams.set("apiKey", geoapifyKey()); url.searchParams.set("format", "json");
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (response.status === 202) return { configured: true, state: "processing", jobId: active.jobId, submitted: active.items.length, updated: 0, rejected: 0 };
    if (!response.ok) throw new Error(`Geoapify batch poll failed (${response.status})`);
    const results = await response.json() as GeoapifyResult[];
    const applied = await applyGeoapifyResults(connection, organizationId, active.items, results);
    await saveGeoapifyBatch(connection, organizationId, null);
    return { configured: true, state: "completed", jobId: active.jobId, submitted: active.items.length, ...applied };
  }
  const submission = await submitGeoapifyBatch(connection, organizationId);
  return { configured: true, state: submission ? "submitted" : "idle", ...(submission ?? {}), updated: 0, rejected: 0 };
}

export async function geocodeDefaultOrganizationAddressesWithGeoapify() {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  return geocodeContactAddressesWithGeoapify(pool, organization.id);
}

const stateByCode: Record<number, string> = {
  11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO",
  21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL",
  28: "SE", 29: "BA", 31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR",
  42: "SC", 43: "RS", 50: "MS", 51: "MT", 52: "GO", 53: "DF",
};

const stateAliases: Record<string, string> = {
  ACRE: "AC", ALAGOAS: "AL", AMAPA: "AP", AMAZONAS: "AM", BAHIA: "BA", CEARA: "CE",
  DISTRITOFEDERAL: "DF", ESPIRITOSANTO: "ES", GOIAS: "GO", MARANHAO: "MA", MATOGROSSO: "MT",
  MATOGROSSODOSUL: "MS", MINASGERAIS: "MG", PARA: "PA", PARAIBA: "PB", PARANA: "PR",
  PERNAMBUCO: "PE", PIAUI: "PI", RIODEJANEIRO: "RJ", RIOGRANDEDONORTE: "RN",
  RIOGRANDEDOSUL: "RS", RONDONIA: "RO", RORAIMA: "RR", SANTACATARINA: "SC",
  SAOPAULO: "SP", SERGIPE: "SE", TOCANTINS: "TO",
};

const key = (value: unknown) => String(value ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "");

const stateKey = (value: unknown) => {
  const normalized = key(value);
  return normalized.length === 2 ? normalized : stateAliases[normalized] ?? normalized;
};

const cityAliases: Record<string, string> = {
  "MG:BRASOPOLIS": "BRAZOPOLIS",
  "MG:SAOTOMEDASLETRAS": "SAOTHOMEDASLETRAS",
  "MG:BELOHORIZINTE": "BELOHORIZONTE",
  "MG:CORREGODOBOMJEJUS": "CORREGODOBOMJESUS",
  "MG:JACUTINHA": "JACUTINGA",
  "MG:MONSEHORPAULO": "MONSENHORPAULO",
  "MG:SAOLORENCO": "SAOLOURENCO",
  "MG:TOCOSDOMOGI": "TOCOSDOMOJI",
  "MG:TRASPONTAS": "TRESPONTAS",
  "MG:TRERSPONTAS": "TRESPONTAS",
  "RJ:CACHOEIRADEMACACU": "CACHOEIRASDEMACACU",
  "RJ:PARATI": "PARATY",
  "SC:SAOMIGUELDOESTE": "SAOMIGUELDOOESTE",
  "SP:ARARIGUAMA": "ARACARIGUAMA",
  "SP:ARAARIGUAMA": "ARACARIGUAMA",
  "SP:EMBU": "EMBUDASARTES",
  "SP:SOABERNARDODOCAMPO": "SAOBERNARDODOCAMPO",
};

const placeByKey = new Map<string, { latitude: number; longitude: number }>();
for (const municipality of municipalities) {
  const state = stateByCode[Number(municipality.codigo_uf)];
  if (!state) continue;
  placeByKey.set(`${state}:${key(municipality.nome)}`, {
    latitude: Number(municipality.latitude),
    longitude: Number(municipality.longitude),
  });
}

let running: Promise<{ candidates: number; matched: number; updated: number }> | null = null;
let addressRunning: Promise<AddressGeocodingResult> | null = null;

export function geocodeContacts(connection: Connection, organizationId: string) {
  if (running) return running;
  running = (async () => {
    const { rows } = await connection.query(
      `SELECT id,city,state FROM contacts
       WHERE organization_id=$1 AND latitude IS NULL AND longitude IS NULL
         AND nullif(trim(city),'') IS NOT NULL AND nullif(trim(state),'') IS NOT NULL`,
      [organizationId],
    );
    const contacts = rows as Array<{ id: string; city: string; state: string }>;
    const matches = contacts.flatMap(contact => {
      const state = stateKey(contact.state);
      const city = key(contact.city);
      const place = placeByKey.get(`${state}:${cityAliases[`${state}:${city}`] ?? city}`);
      return place ? [{ id: contact.id, ...place }] : [];
    });
    let updated = 0;
    for (let offset = 0; offset < matches.length; offset += 2000) {
      const batch = matches.slice(offset, offset + 2000);
      const result: { rowCount?: number | null } = await connection.query(
        `UPDATE contacts c SET latitude=p.latitude,longitude=p.longitude,updated_at=now()
         FROM jsonb_to_recordset($2::jsonb) AS p(id uuid,latitude numeric,longitude numeric)
         WHERE c.organization_id=$1 AND c.id=p.id
           AND c.latitude IS NULL AND c.longitude IS NULL`,
        [organizationId, JSON.stringify(batch)],
      );
      updated += result.rowCount ?? 0;
    }
    return { candidates: contacts.length, matched: matches.length, updated };
  })().finally(() => { running = null; });
  return running;
}

export async function geocodeDefaultOrganizationContacts() {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  return geocodeContacts(pool, organization.id);
}

const onlyDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

async function fetchPostalCodeLocation(postalCode: string) {
  const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${postalCode}`, {
    headers: { "user-agent": "CRM-Aster/1.0 contato@grupoabr.com.br" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`CEP ${postalCode} indisponivel (${response.status})`);
  const data = await response.json() as {
    city?: string;
    state?: string;
    location?: { coordinates?: { latitude?: string | number; longitude?: string | number } };
  };
  const latitude = Number(data.location?.coordinates?.latitude);
  const longitude = Number(data.location?.coordinates?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error(`CEP ${postalCode} sem coordenadas`);
  }
  return { latitude, longitude, city: data.city ?? null, state: data.state ?? null };
}

/**
 * Replaces municipality-centre coordinates with the best public coordinate
 * available for the customer's CEP. This is deliberately labelled
 * `postal_code`: it improves route planning without pretending to be a
 * rooftop/exact-address geocode.
 */
export async function geocodeContactAddresses(
  connection: Connection,
  organizationId: string,
  requestedLimit = 20,
): Promise<AddressGeocodingResult> {
  if (addressRunning) return addressRunning;
  addressRunning = (async () => {
    const limit = Math.max(1, Math.min(100, Math.trunc(requestedLimit)));
    const eligible = `length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
      AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('postal_code','address','rooftop')
      AND CASE WHEN jsonb_typeof(raw_data->'geocoding'->'retryAfterEpoch')='number'
        THEN (raw_data->'geocoding'->>'retryAfterEpoch')::numeric ELSE 0 END <= extract(epoch FROM now())`;
    const { rows } = await connection.query(
      `SELECT regexp_replace(postal_code,'[^0-9]','','g') AS postal_code,count(*)::int AS contacts
       FROM contacts WHERE organization_id=$1 AND ${eligible}
       GROUP BY 1 ORDER BY min(updated_at),1 LIMIT $2`,
      [organizationId, limit],
    );
    let updated = 0;
    let failed = 0;
    const postalCodes = rows as Array<{ postal_code: string; contacts: number }>;
    for (let offset = 0; offset < postalCodes.length; offset += 3) {
      await Promise.all(postalCodes.slice(offset, offset + 3).map(async row => {
        const postalCode = onlyDigits(row.postal_code);
        try {
          const location = await fetchPostalCodeLocation(postalCode);
          const result: { rowCount?: number | null } = await connection.query(
            `UPDATE contacts SET latitude=$2,longitude=$3,
               raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{geocoding}',
                 jsonb_build_object('accuracy','postal_code','provider','BrasilAPI CEP v2','postalCode',$4,'geocodedAt',now())),
               updated_at=now()
             WHERE organization_id=$1 AND regexp_replace(postal_code,'[^0-9]','','g')=$4
               AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('postal_code','address','rooftop')`,
            [organizationId, location.latitude, location.longitude, postalCode],
          );
          updated += result.rowCount ?? 0;
        } catch (error) {
          failed += row.contacts;
          await connection.query(
            `UPDATE contacts SET
               raw_data=jsonb_set(coalesce(raw_data,'{}'::jsonb),'{geocoding}',
                 jsonb_build_object('accuracy','municipality_center','provider','BrasilAPI CEP v2','postalCode',$2,
                   'failedAt',now(),'retryAfterEpoch',extract(epoch FROM now())+86400,
                   'error',left($3,300))),updated_at=now()
             WHERE organization_id=$1 AND regexp_replace(postal_code,'[^0-9]','','g')=$2
               AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('postal_code','address','rooftop')`,
            [organizationId, postalCode, error instanceof Error ? error.message : String(error)],
          );
        }
      }));
    }
    const remaining = Number((await connection.query(
      `SELECT count(*) FROM contacts WHERE organization_id=$1 AND ${eligible}`,
      [organizationId],
    )).rows[0].count);
    return { candidates: postalCodes.reduce((sum, row) => sum + row.contacts, 0), processed: postalCodes.length, updated, failed, remaining };
  })().finally(() => { addressRunning = null; });
  return addressRunning;
}

export async function geocodeDefaultOrganizationContactAddresses(requestedLimit = 50) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  return geocodeContactAddresses(pool, organization.id, requestedLimit);
}
