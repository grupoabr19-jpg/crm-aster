import { getDefaultOrganization, getPool } from "./db";
import { geocodeContactAddressesWithGeoapify } from "./contactGeocoding";

async function main() {
  const pool = await getPool();
  if (!pool) throw new Error("DATABASE_URL is not configured");
  try {
    const organization = await getDefaultOrganization();
    const result = await geocodeContactAddressesWithGeoapify(pool, organization.id);
    console.log(JSON.stringify({ component: "geoapify-address-worker", ...result }));
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error("[Geoapify address worker]", error instanceof Error ? error.message : "failed");
  process.exitCode = 1;
});
