#!/usr/bin/env bash
set -euo pipefail

set -a
source /opt/abr-crm-aster/.env
set +a
api="${EVOLUTION_API_URL%/}"
origin="https://grupoabr.agenciaverticale.com.br"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

request() {
  local name="$1"
  local path="$2"
  local status
  status="$(curl -sS --max-time 20 -H "apikey: $EVOLUTION_API_KEY" -H "origin: $origin" -o "$tmp_dir/$name.json" -w '%{http_code}' "$api$path" || true)"
  printf '%s_http=%s\n' "$name" "$status"
}

request state "/instance/connectionState/$EVOLUTION_INSTANCE_NAME"
request instances "/instance/fetchInstances"
request webhook "/webhook/find/$EVOLUTION_INSTANCE_NAME"

/usr/local/bin/node - "$tmp_dir" "$EVOLUTION_INSTANCE_NAME" <<'NODE'
const fs = require("fs");
const path = require("path");
const [dir, expected] = process.argv.slice(2);
const read = (name) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")); }
  catch (error) { return { parseError: error.message }; }
};
const state = read("state");
const instancesRaw = read("instances");
const webhookRaw = read("webhook");
const instances = Array.isArray(instancesRaw) ? instancesRaw : instancesRaw.instances || [];
const matching = instances
  .filter((item) => [item.name, item.instance?.instanceName, item.instanceName].includes(expected))
  .map((item) => ({
    name: item.name || item.instance?.instanceName || item.instanceName,
    state: item.connectionStatus || item.instance?.state || item.state,
    owner: item.ownerJid || item.instance?.owner || null,
  }));
const webhook = webhookRaw.webhook || webhookRaw;
console.log(`state=${JSON.stringify(state)}`);
console.log(`matching_instances=${JSON.stringify(matching)}`);
console.log(`webhook=${JSON.stringify({enabled:webhook.enabled,url:webhook.url,events:webhook.events,byEvents:webhook.webhookByEvents})}`);
NODE

systemctl show evolution-api.service -p ActiveState -p SubState -p MainPID -p ExecMainStatus --no-pager
