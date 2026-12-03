#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-conversation-sla.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/atendimento-sla-20261129-1710.zip \
  atendimento-sla-20261129-1710 \
  81d2af25be848f8d74634c8aed1c6245850bc2758a72d5f8ad9f490434d089d2 \
  index-B2Ko8oSm.js
cd /opt/abr-crm-aster/current
grep -aF 'SLA vencido' dist/public/assets/index-B2Ko8oSm.js >/dev/null
grep -aF 'Motivo da transfer' dist/public/assets/index-B2Ko8oSm.js >/dev/null
grep -aF 'Assumir atendimento' dist/public/assets/index-B2Ko8oSm.js >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-B2Ko8oSm.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/trpc/conversations.list)" != 500
printf '\nAtendimento, prioridades, transferência e SLA publicados.\n'
