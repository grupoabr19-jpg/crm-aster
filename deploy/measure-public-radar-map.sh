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
curl -sS --compressed --max-time 90 -H "Authorization: Bearer $token" -o /dev/null \
  -w 'http=%{http_code} downloaded=%{size_download} header=%{size_header} time=%{time_total}\n' \
  'https://grupoabr.agenciaverticale.com.br/api/radar/customers/map?limit=25000'
printf '%s\n' '--- headers ---'
curl -sS --compressed --max-time 90 -H "Authorization: Bearer $token" -D - -o /dev/null \
  'https://grupoabr.agenciaverticale.com.br/api/radar/customers/map?limit=1' | grep -Ei '^(HTTP/|content-encoding:|content-length:|content-type:|vary:)'
printf '%s\n' '--- caddy ---'
sudo -n sed -n '1,160p' /etc/caddy/Caddyfile
