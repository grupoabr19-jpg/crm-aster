import "dotenv/config";
import { customerProfile } from "../server/customerProfile";
import { getDefaultOrganization, getPool } from "../server/db";

async function main() {
const pool = await getPool();
const organization = await getDefaultOrganization();
const selected = (await pool.query(
  `SELECT c.id,c.display_name,count(p.contact_id)::int AS lines FROM contacts c
   LEFT JOIN production_import_lines p ON p.contact_id=c.id
   WHERE c.organization_id=$1 GROUP BY c.id ORDER BY count(p.contact_id) DESC,c.updated_at DESC LIMIT 1`, [organization.id],
)).rows[0];
if (!selected) throw new Error("Nenhum cliente disponível para validar o perfil.");
const profile = await customerProfile(selected.id, null);
if (profile.contact.id !== selected.id || !profile.contact.sales_channel || !profile.contact.commercial_region_name) throw new Error("Perfil sem vínculo com canal ou território.");
if (!Number.isFinite(profile.metrics.purchase_count) || !Number.isFinite(profile.metrics.lifetime_value)) throw new Error("Indicadores de compra inválidos.");
if (!Array.isArray(profile.timeline) || !Array.isArray(profile.topProducts)) throw new Error("Histórico comercial inválido.");
console.log(JSON.stringify({
  customer: profile.contact.display_name,
  channel: profile.contact.sales_channel,
  territory: profile.contact.commercial_region_name,
  importedLines: selected.lines,
  purchases: profile.metrics.purchase_count,
  lifetimeValue: profile.metrics.lifetime_value,
  timelineEvents: profile.timeline.length,
  topProducts: profile.topProducts.length,
}, null, 2));
await pool.end();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
