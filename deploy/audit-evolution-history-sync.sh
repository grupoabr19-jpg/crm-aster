#!/usr/bin/env bash
set -euo pipefail

set -a
source /opt/abr-crm-aster/.env
set +a

api="${EVOLUTION_API_URL%/}"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

printf 'crm_release=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
printf 'crm_service='
systemctl is-active abr-crm-aster.service || true
printf 'evolution_service='
systemctl is-active evolution-api.service || true
printf 'crm_health='
curl -sS --max-time 15 http://127.0.0.1:3000/api/health -o "$tmp_dir/health.json" -w '%{http_code}\n' || true

printf 'evolution_version='
/usr/local/bin/node -p "require('/opt/evolution-api/package.json').version"

headers=(-H "apikey: $EVOLUTION_API_KEY" -H 'origin: https://grupoabr.agenciaverticale.com.br')
state_http="$(curl -sS --max-time 20 "${headers[@]}" -o "$tmp_dir/state.json" -w '%{http_code}' "$api/instance/connectionState/$EVOLUTION_INSTANCE_NAME" || true)"
settings_http="$(curl -sS --max-time 20 "${headers[@]}" -o "$tmp_dir/settings.json" -w '%{http_code}' "$api/settings/find/$EVOLUTION_INSTANCE_NAME" || true)"
webhook_http="$(curl -sS --max-time 20 "${headers[@]}" -o "$tmp_dir/webhook.json" -w '%{http_code}' "$api/webhook/find/$EVOLUTION_INSTANCE_NAME" || true)"
messages_http="$(curl -sS --max-time 30 -X POST "${headers[@]}" -H 'content-type: application/json' --data '{"where":{},"offset":20,"page":1}' -o "$tmp_dir/messages.json" -w '%{http_code}' "$api/chat/findMessages/$EVOLUTION_INSTANCE_NAME" || true)"
printf 'evolution_state_http=%s settings_http=%s webhook_http=%s find_messages_http=%s\n' "$state_http" "$settings_http" "$webhook_http" "$messages_http"

/usr/local/bin/node - "$tmp_dir" <<'NODE'
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const read = (name) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); }
  catch { return null; }
};
const health = read('health.json');
console.log(`crm_health_status=${health?.status ?? 'unknown'}`);
const state = read('state.json');
console.log(`instance_connection=${state?.instance?.state ?? state?.state ?? state?.connectionStatus ?? 'unknown'}`);
const settings = read('settings.json');
const value = settings?.settings ?? settings;
console.log(`sync_full_history=${typeof value?.syncFullHistory === 'boolean' ? value.syncFullHistory : 'unknown'}`);
const webhookRaw = read('webhook.json');
const webhook = webhookRaw?.webhook ?? webhookRaw;
const events = Array.isArray(webhook?.events) ? webhook.events : [];
console.log(`webhook_enabled=${webhook?.enabled === true} webhook_url_path_ok=${String(webhook?.url ?? '').endsWith('/api/webhooks/evolution')} messages_upsert=${events.includes('MESSAGES_UPSERT')}`);
const result = read('messages.json');
const envelope = result?.messages;
const rows = Array.isArray(envelope) ? envelope
  : envelope && typeof envelope === 'object'
    ? Object.values(envelope).find(Array.isArray) ?? []
    : [];
const newest = rows[0];
console.log(`evolution_messages_in_first_page=${rows.length}`);
console.log(`evolution_newest_timestamp=${newest?.messageTimestamp ?? 'unknown'}`);
console.log(`evolution_newest_direction=${typeof newest?.key?.fromMe === 'boolean' ? newest.key.fromMe ? 'outbound' : 'inbound' : 'unknown'}`);
console.log(`evolution_recent_directions=${rows.slice(0, 10).map(item => item?.key?.fromMe === true ? 'outbound' : item?.key?.fromMe === false ? 'inbound' : 'unknown').join(',')}`);
console.log(`evolution_latest_inbound_timestamp=${rows.find(item => item?.key?.fromMe === false)?.messageTimestamp ?? 'none_in_first_page'}`);
NODE

printf 'crm_messages_last_24h='
psql "$DATABASE_URL" -AtF'|' -c "SELECT direction,count(*) FROM crm_messages WHERE created_at>now()-interval '24 hours' GROUP BY direction ORDER BY direction;"
printf 'crm_latest_messages='
psql "$DATABASE_URL" -AtF'|' -c "SELECT direction,to_char(max(created_at),'YYYY-MM-DD HH24:MI:SSOF') FROM crm_messages GROUP BY direction ORDER BY direction;"
printf 'webhook_event_errors_last_2h='
journalctl -u abr-crm-aster.service --since '-2 hours' -o cat --no-pager | grep -F -c 'evolution.webhook_event_failed' || true
printf 'known_parameter_type_errors_last_2h='
journalctl -u abr-crm-aster.service --since '-2 hours' -o cat --no-pager | grep -F -c 'inconsistent types deduced for parameter' || true
printf 'webhook_event_errors_last_5m='
journalctl -u abr-crm-aster.service --since '-5 minutes' -o cat --no-pager | grep -F -c 'evolution.webhook_event_failed' || true
printf 'parameter_type_errors_last_5m='
journalctl -u abr-crm-aster.service --since '-5 minutes' -o cat --no-pager | grep -F -c 'inconsistent types deduced for parameter' || true
printf 'deployed_sql_fix='
/usr/local/bin/node -e "const fs=require('fs');const p='/opt/abr-crm-aster/current/index.cjs';const s=fs.readFileSync(p,'utf8');console.log(s.includes('phone::text=\$1::text') && s.includes('\$2::varchar(40)') ? 'present' : 'missing')"
partial_release=/opt/abr-crm-aster/releases/conversations-evolution-db-fix-20261202-1445
if [[ -d "$partial_release" ]]; then
  if [[ $(readlink -f /opt/abr-crm-aster/current) == "$partial_release" ]]; then
    printf 'hotfix_release=active\n'
  else
    printf 'hotfix_release=inactive\n'
  fi
else
  printf 'hotfix_release=absent\n'
fi
