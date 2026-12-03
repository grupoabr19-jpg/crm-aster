#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-ai-decisions.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/ai-agents-20261129-2015.zip \
  ai-agents-20261129-2015 \
  57b6e6a13045244fa98e382e76059171dd06d0c8d52f3f20d11ddd18167cd6af \
  index-Db6wLzaG.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'Operação assistida' dist/public/assets/index-Db6wLzaG.js >/dev/null
grep -aF 'crm_ai_decisions' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-Db6wLzaG.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/trpc/ai.providerStatus)" = 401
printf '\nAgentes de IA, fallback especialista e auditoria publicados.\n'
