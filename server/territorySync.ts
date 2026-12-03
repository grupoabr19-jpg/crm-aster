import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { getDefaultOrganization, getPool } from "./db";

export const DEFAULT_TERRITORY_SHEET_ID = "18WarJapxqvW4s61k5rjE4qTGsDorr29rJ9QkOG0IO2M";
const RETAIL_SOURCE = "Google Sheets · Varejo";
const WHOLESALE_SOURCE = "Google Sheets · Atacado";

type Cell = string | number | boolean | Date | null | undefined;
export type Matrix = Cell[][];
export type Municipality = {
  city: string; cityKey: string; state: string; latitude: number; longitude: number; ddd: number | null;
};
export type TerritoryCity = Municipality & { coverageType: "current" | "potential" };
export type Territory = {
  name: string; channel: "retail" | "wholesale"; hub: Municipality | null; cities: TerritoryCity[];
  sellerName: string | null; specialistName: string | null; corporateContact: string | null;
  constructionContact: string | null; sourceLabel: string;
};

const stateByCode = new Map<number, string>([[11,"RO"],[12,"AC"],[13,"AM"],[14,"RR"],[15,"PA"],[16,"AP"],[17,"TO"],[21,"MA"],[22,"PI"],[23,"CE"],[24,"RN"],[25,"PB"],[26,"PE"],[27,"AL"],[28,"SE"],[29,"BA"],[31,"MG"],[32,"ES"],[33,"RJ"],[35,"SP"],[41,"PR"],[42,"SC"],[43,"RS"],[50,"MS"],[51,"MT"],[52,"GO"],[53,"DF"]]);

export function cityKey(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function text(value: Cell) { return value == null ? "" : String(value).trim(); }
function header(value: Cell) { return cityKey(value).replace(/-/g, " "); }
function nullableText(value: Cell) { return text(value) || null; }
function placeKey(city: string, state: string) {
  const normalized = cityKey(city);
  return `${aliases.get(normalized) ?? normalized}|${state.toUpperCase()}`;
}

const aliases = new Map(Object.entries({
  "braganca": "braganca-paulista",
  "campo-limpo": "campo-limpo-paulista",
  "maripora": "mairipora",
  "santa-rita-sapucai": "santa-rita-do-sapucai",
  "sao-goncalo": "sao-goncalo-do-sapucai",
  "senador": "senador-amaral",
  "ibitiura": "ibitiura-de-minas",
  "brasopolis": "brazopolis",
  "monte-verde": "camanducaia",
}));

const retailHubs: Record<string, [string, string]> = {
  "braganca": ["Bragança Paulista", "SP"],
  "jundiai": ["Jundiaí", "SP"],
  "varginha": ["Varginha", "MG"],
  "pouso-alegre": ["Pouso Alegre", "MG"],
  "pocos-de-caldas": ["Poços de Caldas", "MG"],
  "itajuba": ["Itajubá", "MG"],
  "extrema": ["Extrema", "MG"],
  "cambui": ["Cambuí", "MG"],
};

const currentOverrides: Record<string, [string, string]> = {
  "itajuba|sao-bento": ["São Bento do Sapucaí", "SP"],
  "itajuba|sao-bento-abade": ["São Bento Abade", "MG"],
  "cambui|senador": ["Senador Amaral", "MG"],
  "jundiai|campo-limpo": ["Campo Limpo Paulista", "SP"],
  "varginha|sao-goncalo": ["São Gonçalo do Sapucaí", "MG"],
};

function distanceKm(a: Municipality, b: Municipality) {
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude), dLng = radians(b.longitude - a.longitude);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function municipalityIndex(catalog: Municipality[]) {
  const index = new Map<string, Municipality[]>();
  for (const municipality of catalog) {
    const key = municipality.cityKey;
    const entries = index.get(key) ?? [];
    entries.push(municipality);
    index.set(key, entries);
  }
  return index;
}

function findMunicipality(index: Map<string, Municipality[]>, name: string, state?: string | null, near?: Municipality | null) {
  const key = aliases.get(cityKey(name)) ?? cityKey(name);
  let candidates = index.get(key) ?? [];
  if (state) candidates = candidates.filter(candidate => candidate.state === state.toUpperCase());
  if (candidates.length <= 1 || !near) return candidates[0] ?? null;
  return [...candidates].sort((a, b) => distanceKm(a, near) - distanceKm(b, near))[0] ?? null;
}

export function loadMunicipalities(filePath = process.env.MUNICIPALITIES_JSON_PATH) {
  const candidates = [filePath, resolve(process.cwd(), "data", "municipios.json"), resolve(process.cwd(), "Radar comercial", "data", "municipios.json")].filter(Boolean) as string[];
  let raw: Array<Record<string, unknown>> | null = null;
  for (const candidate of candidates) {
    try { raw = JSON.parse(readFileSync(candidate, "utf8").replace(/^\uFEFF/, "")); break; } catch { /* try next packaged location */ }
  }
  if (!raw) throw new Error("Catálogo de municípios não encontrado no pacote da aplicação.");
  return raw.map(item => ({
    city: String(item.nome), cityKey: cityKey(item.nome), state: stateByCode.get(Number(item.codigo_uf)) ?? "",
    latitude: Number(item.latitude), longitude: Number(item.longitude),
    ddd: Number.isFinite(Number(item.ddd)) ? Number(item.ddd) : null,
  })).filter(item => item.state && Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
}

function addTerritoryCity(target: Map<string, TerritoryCity>, municipality: Municipality, coverageType: "current" | "potential") {
  const key = placeKey(municipality.city, municipality.state);
  const existing = target.get(key);
  if (!existing || coverageType === "current") target.set(key, { ...municipality, coverageType });
}

export function parseRetailMatrix(rows: Matrix, catalog: Municipality[]) {
  const regionRow = rows.findIndex(row => header(row[0]) === "regiao");
  const potentialRow = rows.findIndex(row => header(row[0]) === "municipios potenciais");
  if (regionRow < 0 || potentialRow <= regionRow) throw new Error("A aba Varejo não contém os blocos REGIÃO e MUNICÍPIOS POTENCIAIS esperados.");
  const index = municipalityIndex(catalog);
  const territories: Territory[] = [];
  const warnings: string[] = [];
  const width = Math.max(...rows.map(row => row.length), 0);
  for (let column = 1; column < width; column += 1) {
    const regionName = text(rows[regionRow]?.[column]);
    if (!regionName) continue;
    const hubDefinition = retailHubs[cityKey(regionName)];
    if (!hubDefinition) continue;
    const hub = findMunicipality(index, hubDefinition[0], hubDefinition[1]);
    if (!hub) throw new Error(`Cidade-polo não encontrada: ${hubDefinition.join("/")}`);
    const cities = new Map<string, TerritoryCity>();
    addTerritoryCity(cities, hub, "current");
    for (let row = regionRow + 1; row < potentialRow; row += 1) {
      const value = text(rows[row]?.[column]);
      if (!value) continue;
      const override = currentOverrides[`${cityKey(regionName)}|${cityKey(value)}`];
      const municipality = findMunicipality(index, override?.[0] ?? value, override?.[1], hub);
      if (municipality) addTerritoryCity(cities, municipality, "current");
      else warnings.push(`${regionName}: cidade atual não reconhecida: ${value}`);
    }
    for (let row = potentialRow + 1; row < rows.length; row += 1) {
      const value = text(rows[row]?.[column]);
      if (!value || /lim[ií]trofe/i.test(value)) continue;
      const parsed = value.match(/^(.+?)\s*\(([A-Z]{2})\)\s*$/i);
      if (!parsed) continue;
      const municipality = findMunicipality(index, parsed[1], parsed[2], hub);
      if (municipality) addTerritoryCity(cities, municipality, "potential");
      else warnings.push(`${regionName}: município potencial não reconhecido: ${value}`);
    }
    territories.push({
      name: regionName, channel: "retail", hub, cities: [...cities.values()],
      sellerName: nullableText(rows[1]?.[column]), specialistName: nullableText(rows[2]?.[column]),
      corporateContact: nullableText(rows[3]?.[column]), constructionContact: nullableText(rows[4]?.[column]),
      sourceLabel: RETAIL_SOURCE,
    });
  }
  return { territories, warnings };
}

export function parseWholesaleMatrix(rows: Matrix, catalog: Municipality[]) {
  const headerRow = rows.findIndex(row => header(row[0]) === "vendedor externo");
  if (headerRow < 0) throw new Error("A aba Atacado não contém o cabeçalho VENDEDOR EXTERNO esperado.");
  const bySeller = new Map<string, { ddds: Set<number>; principals: string[] }>();
  let seller = "";
  for (let row = headerRow + 1; row < rows.length; row += 1) {
    seller = text(rows[row]?.[0]) || seller;
    const ddds = text(rows[row]?.[1]).match(/\d{2}/g)?.map(Number) ?? [];
    if (!seller || !ddds.length) continue;
    const entry = bySeller.get(seller) ?? { ddds: new Set<number>(), principals: [] };
    ddds.forEach(ddd => entry.ddds.add(ddd));
    const principals = text(rows[row]?.[2]).split(/[,;/]/).map(value => value.trim()).filter(Boolean);
    entry.principals.push(...principals);
    bySeller.set(seller, entry);
  }
  const index = municipalityIndex(catalog);
  const territories: Territory[] = [];
  for (const [sellerName, entry] of bySeller) {
    const municipalities = catalog.filter(item => item.ddd != null && entry.ddds.has(item.ddd));
    const principal = entry.principals.map(name => findMunicipality(index, name, null)).find(Boolean) ?? null;
    const hub = principal || municipalities[0] || null;
    territories.push({
      name: `Atacado · ${sellerName}`, channel: "wholesale", hub,
      cities: municipalities.map(city => ({ ...city, coverageType: "current" as const })),
      sellerName, specialistName: null, corporateContact: null, constructionContact: null, sourceLabel: WHOLESALE_SOURCE,
    });
  }
  territories.push({
    name: "Atacado · Sem região definida", channel: "wholesale", hub: null, cities: [], sellerName: null,
    specialistName: null, corporateContact: null, constructionContact: null, sourceLabel: WHOLESALE_SOURCE,
  });
  return territories;
}

export function classifyPlace(city: string | null, state: string | null, retail: Map<string, string>, municipalityByPlace: Map<string, Municipality>, wholesaleByDdd: Map<number, string>, fallbackRegion: string) {
  const key = placeKey(city ?? "", state ?? "");
  const retailRegion = retail.get(key);
  if (retailRegion) return { salesChannel: "retail" as const, regionName: retailRegion };
  const municipality = municipalityByPlace.get(key);
  return { salesChannel: "wholesale" as const, regionName: municipality?.ddd != null ? (wholesaleByDdd.get(municipality.ddd) ?? fallbackRegion) : fallbackRegion };
}

export async function downloadTerritoryWorkbook(sheetId = process.env.RADAR_TERRITORY_SHEET_ID || DEFAULT_TERRITORY_SHEET_ID) {
  const response = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx`, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`Não foi possível baixar a planilha de rotas (${response.status}).`);
  return Buffer.from(await response.arrayBuffer());
}

export function parseTerritoryWorkbook(buffer: Buffer, catalog: Municipality[]) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const matrix = (sheetName: string) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) throw new Error(`Aba obrigatória não encontrada: ${sheetName}`);
    return XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: false, defval: "" }) as Matrix;
  };
  const retail = parseRetailMatrix(matrix("Varejo"), catalog);
  return { retail: retail.territories, wholesale: parseWholesaleMatrix(matrix("Atacado"), catalog), warnings: retail.warnings };
}

type StoredTerritory = Territory & { id: string };

export async function syncCommercialTerritories(buffer?: Buffer) {
  const catalog = loadMunicipalities();
  const parsed = parseTerritoryWorkbook(buffer ?? await downloadTerritoryWorkbook(), catalog);
  const org = await getDefaultOrganization();
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`commercial-territories:${org.id}`]);
    const stored: StoredTerritory[] = [];
    for (const territory of [...parsed.retail, ...parsed.wholesale]) {
      const { rows } = await client.query(
        `INSERT INTO commercial_regions (organization_id,name,active,channel,hub_city,hub_state,hub_latitude,hub_longitude,seller_name,specialist_name,corporate_contact,construction_contact,source_label)
         VALUES ($1,$2,true,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (organization_id,name) DO UPDATE SET active=true,channel=EXCLUDED.channel,hub_city=EXCLUDED.hub_city,hub_state=EXCLUDED.hub_state,
           hub_latitude=EXCLUDED.hub_latitude,hub_longitude=EXCLUDED.hub_longitude,seller_name=EXCLUDED.seller_name,specialist_name=EXCLUDED.specialist_name,
           corporate_contact=EXCLUDED.corporate_contact,construction_contact=EXCLUDED.construction_contact,source_label=EXCLUDED.source_label
         RETURNING id`,
        [org.id, territory.name, territory.channel, territory.hub?.city ?? null, territory.hub?.state ?? null,
          territory.hub?.latitude ?? null, territory.hub?.longitude ?? null, territory.sellerName, territory.specialistName,
          territory.corporateContact, territory.constructionContact, territory.sourceLabel],
      );
      stored.push({ ...territory, id: rows[0].id });
    }
    const regionIds = stored.map(region => region.id);
    await client.query("DELETE FROM commercial_region_cities WHERE region_id = ANY($1::uuid[])", [regionIds]);
    for (const territory of stored) {
      for (let offset = 0; offset < territory.cities.length; offset += 500) {
        const cities = territory.cities.slice(offset, offset + 500);
        await client.query(
          `WITH data AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(city_key text,city text,state text,latitude numeric,longitude numeric,ddd integer,coverage_type text))
           INSERT INTO commercial_region_cities (region_id,city_key,city,state,latitude,longitude,ddd,coverage_type,source_name)
           SELECT $2,city_key,city,state,latitude,longitude,ddd,coverage_type,$3 FROM data`,
          [JSON.stringify(cities.map(city => ({ city_key: city.cityKey, city: city.city, state: city.state, latitude: city.latitude, longitude: city.longitude, ddd: city.ddd, coverage_type: city.coverageType }))), territory.id, territory.sourceLabel],
        );
      }
    }
    const retailByPlace = new Map<string, string>();
    const wholesaleByDdd = new Map<number, string>();
    const idByName = new Map(stored.map(region => [region.name, region.id]));
    for (const territory of stored) {
      if (territory.channel === "retail") for (const city of territory.cities) if (city.coverageType === "current") retailByPlace.set(placeKey(city.city, city.state), territory.name);
      if (territory.channel === "wholesale") for (const city of territory.cities) if (city.ddd != null) wholesaleByDdd.set(city.ddd, territory.name);
    }
    const municipalityByPlace = new Map(catalog.map(city => [placeKey(city.city, city.state), city]));
    const fallbackRegion = "Atacado · Sem região definida";
    const contacts = await client.query("SELECT id,city,state FROM contacts WHERE organization_id=$1", [org.id]);
    let retailContacts = 0, wholesaleContacts = 0, wholesaleAssigned = 0;
    for (let offset = 0; offset < contacts.rows.length; offset += 1000) {
      const updates = contacts.rows.slice(offset, offset + 1000).map((contact: { id: string; city: string | null; state: string | null }) => {
        const classification = classifyPlace(contact.city, contact.state, retailByPlace, municipalityByPlace, wholesaleByDdd, fallbackRegion);
        if (classification.salesChannel === "retail") retailContacts += 1;
        else { wholesaleContacts += 1; if (classification.regionName !== fallbackRegion) wholesaleAssigned += 1; }
        return { id: contact.id, sales_channel: classification.salesChannel, region_name: classification.regionName, region_id: idByName.get(classification.regionName) };
      });
      await client.query(
        `WITH data AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,sales_channel text,region_name text,region_id uuid))
         UPDATE contacts c SET sales_channel=data.sales_channel,commercial_region_id=data.region_id,region_name=data.region_name,updated_at=now()
         FROM data WHERE c.id=data.id`, [JSON.stringify(updates)],
      );
    }
    await client.query("COMMIT");
    return {
      retailRegions: parsed.retail.length, wholesaleRegions: parsed.wholesale.length,
      currentRetailCities: parsed.retail.flatMap(region => region.cities).filter(city => city.coverageType === "current").length,
      potentialRetailCities: parsed.retail.flatMap(region => region.cities).filter(city => city.coverageType === "potential").length,
      retailContacts, wholesaleContacts, wholesaleAssigned, wholesaleUnassigned: wholesaleContacts - wholesaleAssigned,
      warnings: parsed.warnings,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
