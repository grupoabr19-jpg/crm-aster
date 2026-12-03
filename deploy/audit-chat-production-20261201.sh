#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
base=http://127.0.0.1:3000
printf 'release=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
printf 'service='; systemctl is-active abr-crm-aster.service
printf 'evolution_health='; curl -sS --max-time 20 "$base/api/health"; printf '\n'
printf 'conversation_counts='; psql "$DATABASE_URL" -AtF'|' -c "SELECT status,count(*) FROM crm_conversations GROUP BY status ORDER BY status;"
printf 'messages_24h='; psql "$DATABASE_URL" -AtF'|' -c "SELECT direction,count(*) FROM crm_messages WHERE created_at>now()-interval '24 hours' GROUP BY direction ORDER BY direction;"
printf 'latest_message='; psql "$DATABASE_URL" -AtF'|' -c "SELECT direction,to_char(max(created_at),'YYYY-MM-DD HH24:MI:SSOF') FROM crm_messages GROUP BY direction ORDER BY direction;"
printf 'missing_photos='; psql "$DATABASE_URL" -Atqc "SELECT count(*) FROM crm_conversations WHERE profile_picture_url IS NULL OR profile_picture_url='';"
printf 'lid_conversations='; psql "$DATABASE_URL" -Atqc "SELECT count(*) FROM crm_conversations WHERE external_key LIKE '%@lid' OR phone LIKE '%@lid';"
printf 'tagged_conversations='; psql "$DATABASE_URL" -Atqc "SELECT count(DISTINCT conversation_id) FROM crm_conversation_tags;"
api=${EVOLUTION_API_URL%/}
printf 'evolution_service='; systemctl is-active evolution-api.service || true
headers=(-H "apikey: $EVOLUTION_API_KEY" -H 'origin: https://grupoabr.agenciaverticale.com.br')
printf 'evolution_state='; curl -sS --max-time 30 "${headers[@]}" -w '|http=%{http_code}' "$api/instance/connectionState/$EVOLUTION_INSTANCE_NAME" || true; printf '\n'
printf 'instances='; curl -sS --max-time 30 "${headers[@]}" -w '|http=%{http_code}' "$api/instance/fetchInstances" | /usr/local/bin/node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const [body,http]=s.split('|http=');try{const v=JSON.parse(body);console.log(JSON.stringify({http,instances:(Array.isArray(v)?v:[]).map(x=>({name:x.name||x.instanceName||x.instance?.instanceName,state:x.connectionStatus||x.instance?.state||x.state}))}))}catch{console.log(JSON.stringify({http,body:body.slice(0,300)}))}})" || true
printf 'webhook='; curl -sS --max-time 30 "${headers[@]}" -w '|http=%{http_code}' "$api/webhook/find/$EVOLUTION_INSTANCE_NAME" | /usr/local/bin/node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const [body,http]=s.split('|http=');try{const v=JSON.parse(body);console.log(JSON.stringify({http,enabled:v.enabled,url:v.url,events:v.events,webhook:v.webhook&&{enabled:v.webhook.enabled,url:v.webhook.url,events:v.webhook.events}}))}catch{console.log(JSON.stringify({http,body:body.slice(0,300)}))}})" || true
systemctl show evolution-api.service -p ActiveState -p SubState -p NRestarts -p MainPID || true
journalctl -u evolution-api.service --since '-30 minutes' --no-pager | tail -n 120 || true
journalctl -u abr-crm-aster.service --since '-30 minutes' --no-pager | grep -Ei 'error|evolution|webhook|failed' | tail -n 80 || true
