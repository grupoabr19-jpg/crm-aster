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
