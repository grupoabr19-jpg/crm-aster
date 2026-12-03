#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
api="${EVOLUTION_API_URL%/}"
origin="https://grupoabr.agenciaverticale.com.br"
headers=(-H "apikey: $EVOLUTION_API_KEY" -H "origin: $origin")
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
status="$(curl -sS --max-time 30 "${headers[@]}" -o "$tmp" -w '%{http_code}' "$api/instance/connect/$EVOLUTION_INSTANCE_NAME" || true)"
printf 'connect_http=%s\n' "$status"
/usr/local/bin/node - "$tmp" <<'NODE'
const fs=require('fs');
const body=fs.readFileSync(process.argv[2],'utf8');
try { const v=JSON.parse(body); console.log(JSON.stringify({instance:v.instance,state:v.state,status:v.status,message:v.message,error:v.error,hasQr:Boolean(v.base64||v.qrcode?.base64||v.code),pairingCode:v.pairingCode||v.code||null})); }
catch { console.log(body.slice(0,300)); }
NODE
sleep 5
curl -sS --max-time 20 "${headers[@]}" "$api/instance/connectionState/$EVOLUTION_INSTANCE_NAME"
printf '\n'
