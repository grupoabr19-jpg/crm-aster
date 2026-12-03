#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
open_id=$(psql "$DATABASE_URL" -Atqc "SELECT open_id FROM users ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END,id LIMIT 1")
token=$(OPEN_ID="$open_id" /usr/local/bin/node - <<'NODE'
const {createHmac}=require('node:crypto');
const payload=Buffer.from(JSON.stringify({openId:process.env.OPEN_ID,exp:Date.now()+3600000})).toString('base64url');
process.stdout.write(`${payload}.${createHmac('sha256',process.env.SESSION_SECRET).update(payload).digest('base64url')}`);
NODE
)
failed=0
paths=(
  '/api/radar/dashboard'
  '/api/radar/customers?limit=25'
  '/api/radar/customers/map?limit=25000'
  '/api/radar/route-candidates?limit=25'
  '/api/radar/prospects'
  '/api/radar/regions'
  '/api/radar/visits'
  '/api/radar/agenda?period=week&date=2026-11-30'
  '/api/radar/routes'
  '/api/radar/cnaes'
  '/api/radar/enrichment/cnae/status'
  '/api/radar/segments'
  '/api/radar/geocoding/status'
)
for path in "${paths[@]}"; do
  result=$(curl -sS --max-time 90 -H "Authorization: Bearer $token" -o /dev/null \
    -w '%{http_code}|%{size_download}|%{time_total}' "http://127.0.0.1:3000$path") || result='000|0|timeout'
  IFS='|' read -r status bytes elapsed <<<"$result"
  printf '%s status=%s bytes=%s time=%s\n' "$path" "$status" "$bytes" "$elapsed"
  [[ $status == 200 ]] || failed=1
done
exit "$failed"
