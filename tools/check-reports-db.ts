import { detailedReports } from "../server/reports";

async function main() {
  const report = await detailedReports(30);
  console.log(JSON.stringify({
    period: report.days,
    summary: report.summary,
    rows: {
      sellers: report.sellers.length,
      departments: report.departments.length,
      funnel: report.funnel.length,
      customers: report.customers.length,
      products: report.products.length,
      cnaes: report.cnaes.length,
    },
  }, null, 2));
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
