#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-route-lifecycle.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/rotas-agenda-20261129-1830.zip \
  rotas-agenda-20261129-1830 \
  62ae6359f516157745a39ec9dea8e59c3d78bc9f3bfd8fd5a575109ed1b2fded \
  index-PuqvHljM.js
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'savedRoutesPanel' dist/public/assets/index-PuqvHljM.js >/dev/null
grep -aF 'default_visit_duration_minutes' index.cjs >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT status,count(*) FROM radar_routes GROUP BY status ORDER BY status;"
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-PuqvHljM.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/routes)" = 401
printf '\nRotas, agenda, edição, duplicação e ciclo operacional publicados.\n'
