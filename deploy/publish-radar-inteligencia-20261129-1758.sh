#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-radar-intelligence.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/radar-inteligencia-20261129-1758.zip \
  radar-inteligencia-20261129-1758 \
  0a7f38335cb9f95130fdeea5d03035e1bec14460296315a89e78e05fb5fd839c \
  index-C7ZknJ9g.js
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'mapCustomerFilters' dist/public/assets/index-C7ZknJ9g.js >/dev/null
grep -aF 'geocoding/addresses' dist/public/assets/index-C7ZknJ9g.js >/dev/null
grep -aF '/routes/suggestions' index.cjs >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM contacts c WHERE c.sales_channel='retail' AND NOT EXISTS (SELECT 1 FROM commercial_regions r JOIN commercial_region_cities rc ON rc.region_id=r.id WHERE r.id=c.commercial_region_id AND r.channel='retail' AND rc.coverage_type='current')" | grep -Fx 0
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT sales_channel,count(*) FROM contacts GROUP BY sales_channel ORDER BY sales_channel;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT city,state,sales_channel,count(*) FROM contacts WHERE lower(city)=lower('Pouso Alegre') AND state='MG' GROUP BY city,state,sales_channel;"
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-C7ZknJ9g.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/geocoding/status)" = 401
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/radar/segments)" = 401
printf '\nRadar: filtros, pontos por CEP, CNAEs, segmentos e rotas publicados.\n'
