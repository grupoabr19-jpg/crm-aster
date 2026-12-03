#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
open_id=$(psql "$DATABASE_URL" -Atqc "SELECT open_id FROM users ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END,id LIMIT 1")
test -n "$open_id"
token=$(OPEN_ID="$open_id" /usr/local/bin/node - <<'NODE'
const {createHmac}=require('node:crypto');
const payload=Buffer.from(JSON.stringify({openId:process.env.OPEN_ID,exp:Date.now()+3600000})).toString('base64url');
const signature=createHmac('sha256',process.env.SESSION_SECRET).update(payload).digest('base64url');
process.stdout.write(`${payload}.${signature}`);
NODE
)
response=$(mktemp /tmp/radar-map.XXXXXX.json)
trap 'rm -f -- "$response"' EXIT
curl -sS --max-time 60 -H "Authorization: Bearer $token" \
  -o "$response" -w 'http=%{http_code} bytes=%{size_download} time=%{time_total}\n' \
  'http://127.0.0.1:3000/api/radar/customers/map?limit=25000'
/usr/local/bin/node - "$response" <<'NODE'
const fs=require('node:fs');
const payload=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(!Array.isArray(payload.rows)) throw new Error(JSON.stringify(payload).slice(0,500));
const counts=payload.rows.reduce((out,row)=>{const key=row.portfolio_status||'missing';out[key]=(out[key]||0)+1;return out;},{});
const located=payload.rows.filter(row=>Number.isFinite(Number(row.latitude))&&Number.isFinite(Number(row.longitude))).length;
console.log(JSON.stringify({rows:payload.rows.length,located,counts,sample:payload.rows.slice(0,2).map(row=>({id:row.id,status:row.portfolio_status,lat:row.latitude,lng:row.longitude}))}));
NODE
journalctl -u abr-crm-aster.service --since '10 minutes ago' --no-pager | tail -n 40
