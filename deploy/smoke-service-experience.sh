#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
open_id=$(psql "$DATABASE_URL" -Atqc "SELECT open_id FROM users WHERE active=true ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END,id LIMIT 1")
token=$(OPEN_ID="$open_id" /usr/local/bin/node - <<'NODE'
const {createHmac}=require('node:crypto');
const payload=Buffer.from(JSON.stringify({openId:process.env.OPEN_ID,exp:Date.now()+3600000})).toString('base64url');
process.stdout.write(`${payload}.${createHmac('sha256',process.env.SESSION_SECRET).update(payload).digest('base64url')}`);
NODE
)
call_trpc() {
  local procedure="$1" input="$2" output="$3"
  local encoded
  encoded=$(INPUT="$input" /usr/local/bin/node -e 'process.stdout.write(encodeURIComponent(process.env.INPUT))')
  curl -fsS --max-time 30 -H "Authorization: Bearer $token" "http://127.0.0.1:3000/api/trpc/$procedure?input=$encoded" -o "$output"
  /usr/local/bin/node -e "const x=require('$output');if(!x.result?.data?.json)process.exit(1);console.log('$procedure ok')"
}
call_trpc admin.serviceAdministration '{"json":null}' /tmp/service-experience-admin.json
call_trpc ai.studio '{"json":null}' /tmp/service-experience-ai.json
call_trpc conversations.list '{"json":{"status":"open","scope":"team"}}' /tmp/service-experience-conversations.json
/usr/local/bin/node - <<'NODE'
const admin=require('/tmp/service-experience-admin.json').result.data.json;
const studio=require('/tmp/service-experience-ai.json').result.data.json;
const conversations=require('/tmp/service-experience-conversations.json').result.data.json;
if(!Array.isArray(admin.users)||!Array.isArray(admin.departments)||!Array.isArray(admin.channels)||!Array.isArray(admin.businessHours)) throw new Error('administracao incompleta');
if(!Array.isArray(studio.agents)||!Array.isArray(studio.knowledgeBases)||!Array.isArray(studio.bots)||!Array.isArray(studio.channels)) throw new Error('studio incompleto');
if(!Array.isArray(conversations)) throw new Error('conversas invalidas');
if(admin.channels.length<1||admin.businessHours.length<1) throw new Error('canal ou horario padrao ausente');
console.log(JSON.stringify({users:admin.users.length,departments:admin.departments.length,channels:admin.channels.length,businessHours:admin.businessHours.length,agents:studio.agents.length,bases:studio.knowledgeBases.length,bots:studio.bots.length,conversations:conversations.length}));
NODE
asset=$(curl -fsS --max-time 15 https://grupoabr.agenciaverticale.com.br/ | grep -oE 'index-[A-Za-z0-9_-]+\.js' | head -n1)
test "$asset" = 'index-DCVdpfAh.js'
printf 'frontend=%s\n' "$asset"
