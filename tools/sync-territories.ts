import "dotenv/config";
import { syncCommercialTerritories } from "../server/territorySync";

syncCommercialTerritories()
  .then(result => { console.log(JSON.stringify(result, null, 2)); process.exitCode = 0; })
  .catch(error => { console.error(error); process.exitCode = 1; });
