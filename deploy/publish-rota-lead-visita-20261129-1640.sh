#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-route-leads.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/rota-lead-visita-20261129-1640.zip \
  rota-lead-visita-20261129-1640 \
  8d87668d9da6e77bceb83857100645598071af0f87168501d17758f7094df928 \
  index-Du5dNePX.js
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'Explique por que a visita' dist/public/assets/index-Du5dNePX.js >/dev/null
grep -aF 'parada da rota' dist/public/assets/index-Du5dNePX.js >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM pg_indexes WHERE indexname='crm_opportunities_route_stop_unique'" | grep -Fx 1
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/visits)" = 401
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/visits/11111111-1111-4111-8111-111111111111/photo)" = 401
printf '\nRota, cards e relatórios de visita publicados e verificados.\n'
