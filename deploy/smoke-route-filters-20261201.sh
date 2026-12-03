#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
base=http://127.0.0.1:3000
open_id=$(psql "$DATABASE_URL" -Atqc "SELECT open_id FROM users WHERE active=true ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END,id LIMIT 1")
token=$(OPEN_ID="$open_id" /usr/local/bin/node - <<'NODE'
const {createHmac}=require('node:crypto');
const payload=Buffer.from(JSON.stringify({openId:process.env.OPEN_ID,exp:Date.now()+3600000})).toString('base64url');
process.stdout.write(`${payload}.${createHmac('sha256',process.env.SESSION_SECRET).update(payload).digest('base64url')}`);
NODE
)
printf 'filter_options_time='; curl -fsS --max-time 30 -H "Authorization: Bearer $token" "$base/api/radar/routes/filter-options" -o /tmp/route-options.json -w '%{time_total}\n'
/usr/local/bin/node -e "const v=require('/tmp/route-options.json'); if(!Array.isArray(v.segments)||!Array.isArray(v.products)||!Array.isArray(v.statuses)) process.exit(1); console.log(JSON.stringify({segments:v.segments.length,products:v.products.length,statuses:v.statuses}))"
printf 'route_suggestion_time='; curl -fsS --max-time 60 -H "Authorization: Bearer $token" -H 'content-type: application/json' -d '{"origin":{"city":"Campinas","state":"SP"},"destination":{"city":"Jundiai","state":"SP"},"corridorKm":15,"maxStops":5,"statuses":["active","inactive","prospect"],"segment":"","product":"","cnae":"","minRevenue":null,"maxRevenue":null}' "$base/api/radar/routes/suggestions" -o /tmp/route-suggestions.json -w '%{time_total}\n'
/usr/local/bin/node -e "const v=require('/tmp/route-suggestions.json'); if(!Array.isArray(v.suggestions)) process.exit(1); console.log(JSON.stringify({origin:v.origin.city,destination:v.destination.city,suggestions:v.suggestions.length,first:v.suggestions[0]&&{status:v.suggestions[0].portfolioStatus,revenue:v.suggestions[0].historicalRevenue,cnae:v.suggestions[0].primaryCnae}}))"
