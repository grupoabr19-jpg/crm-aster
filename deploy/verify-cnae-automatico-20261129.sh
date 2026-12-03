#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT count(*) FILTER(WHERE primary_cnae IS NOT NULL) AS enriched,count(*) FILTER(WHERE primary_cnae IS NULL AND length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))=14) AS pending FROM contacts WHERE status<>'prospect';"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT primary_cnae,cnae_description,count(*) FROM contacts WHERE primary_cnae IS NOT NULL GROUP BY primary_cnae,cnae_description ORDER BY count(*) DESC LIMIT 10;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT cnae,review_status,fit_score,source_customer_count,description FROM radar_cnae_curations ORDER BY fit_score DESC,source_customer_count DESC LIMIT 10;"
sudo -n journalctl -u abr-crm-aster.service --since '-5 minutes' --no-pager | grep -E 'CNAE enrichment|Server listening|error|Error' || true
