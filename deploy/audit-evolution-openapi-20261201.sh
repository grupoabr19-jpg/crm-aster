#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
api="${EVOLUTION_API_URL%/}"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl -sS --max-time 30 -H "apikey: $EVOLUTION_API_KEY" -H 'origin: https://grupoabr.agenciaverticale.com.br' "$api/docs-json" -o "$tmp"
/usr/local/bin/node - "$tmp" <<'NODE'
const fs = require("fs");
const doc = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const [path, methods] of Object.entries(doc.paths || {})) {
  if (/instance\/(restart|connect)|fetchProfilePicture/i.test(path)) {
    console.log(path, Object.keys(methods).join(","));
  }
}
NODE
