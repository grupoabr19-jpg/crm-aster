#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
api="${EVOLUTION_API_URL%/}"
origin="https://grupoabr.agenciaverticale.com.br"
phone="$(psql "$DATABASE_URL" -Atqc "SELECT regexp_replace(phone,'\\D','','g') FROM crm_conversations WHERE coalesce(profile_picture_url,'')='' AND phone !~ '@' AND length(regexp_replace(phone,'\\D','','g'))>=10 ORDER BY last_message_at DESC LIMIT 1")"
if [[ -z "$phone" ]]; then echo 'no_phone'; exit 0; fi
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
status="$(curl -sS --max-time 30 -X POST -H "apikey: $EVOLUTION_API_KEY" -H "origin: $origin" -H 'content-type: application/json' --data "{\"number\":\"$phone\"}" -o "$tmp" -w '%{http_code}' "$api/chat/fetchProfilePictureUrl/$EVOLUTION_INSTANCE_NAME" || true)"
printf 'phone_suffix=%s http=%s\n' "${phone: -4}" "$status"
/usr/local/bin/node - "$tmp" <<'NODE'
const fs=require('fs');const body=fs.readFileSync(process.argv[2],'utf8');
try { const v=JSON.parse(body); console.log(JSON.stringify({hasPicture:Boolean(v.profilePictureUrl||v.picture||v.url),status:v.status,error:v.error,message:v.message})); }
catch { console.log(body.slice(0,240)); }
NODE
