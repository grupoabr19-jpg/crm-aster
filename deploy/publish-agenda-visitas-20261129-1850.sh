#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-visit-agenda.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/agenda-visitas-20261129-1850.zip \
  agenda-visitas-20261129-1850 \
  eebd4a6b945cb6f2c0f3efc58b34f4bf4d42df078c31d735399bbc7a89e750a1 \
  index-EmfacKAu.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'visitAgendaPanel' dist/public/assets/index-EmfacKAu.js >/dev/null
grep -aF '/route-stops/' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-EmfacKAu.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' 'https://grupoabr.agenciaverticale.com.br/api/radar/agenda?period=day&date=2026-11-29')" = 401
printf '\nAgenda diária, semanal e mensal, chegada e relatório de visita publicados.\n'
