#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-territories.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/territorios-comerciais-20261129-1630.zip \
  territorios-comerciais-20261129-1630 \
  d1bae351860f97193eddcc011bef9a314bc418b942af7c90182a2475e924859d \
  index-DcZKp6P0.js
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster/current
/usr/local/bin/node territory-sync.cjs | tee /opt/abr-crm-aster/territory-sync-20261129-1630.json
/usr/local/bin/node -e "const fs=require('fs');const value=JSON.parse(fs.readFileSync('/opt/abr-crm-aster/territory-sync-20261129-1630.json','utf8'));if(value.warnings.length)throw new Error('Há cidades não reconhecidas: '+value.warnings.join('; '));if(value.currentRetailCities<1||value.retailContacts<1||value.wholesaleContacts<1)throw new Error('Classificação comercial incompleta');"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT sales_channel,count(*) FROM contacts GROUP BY sales_channel ORDER BY sales_channel;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT channel,count(*) AS regions,sum((SELECT count(*) FROM commercial_region_cities rc WHERE rc.region_id=r.id)) AS cities FROM commercial_regions r WHERE active GROUP BY channel ORDER BY channel;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT city,state,sales_channel,count(*) FROM contacts WHERE lower(city)=lower('Pouso Alegre') AND state='MG' GROUP BY city,state,sales_channel;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM contacts c WHERE c.sales_channel='retail' AND NOT EXISTS (SELECT 1 FROM commercial_regions r JOIN commercial_region_cities rc ON rc.region_id=r.id WHERE r.id=c.commercial_region_id AND r.channel='retail' AND rc.coverage_type='current')" | grep -Fx 0
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-DcZKp6P0.js' >/dev/null
printf '\nTerritórios comerciais publicados, sincronizados e verificados.\n'
