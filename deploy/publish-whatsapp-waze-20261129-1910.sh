#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-route-messages.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/whatsapp-waze-20261129-1910.zip \
  whatsapp-waze-20261129-1910 \
  b15892e5df881aaced91129f0724ddbc6b77b6ee44f95b3e0b4e03db2e1ea6d7 \
  index-oJOMKJ_B.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'Confirmar visita' dist/public/assets/index-oJOMKJ_B.js >/dev/null
grep -aF 'radar_message_dispatches' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-oJOMKJ_B.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/message-dispatches)" = 401
printf '\nWhatsApp, Waze, confirmações, lembretes e auditoria de disparos publicados.\n'
