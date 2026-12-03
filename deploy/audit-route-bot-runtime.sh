#!/usr/bin/env bash
set -euo pipefail

echo "NODE=$(node --version)"
echo "COREPACK=$(corepack --version 2>/dev/null || true)"
echo "SERVICE=$(systemctl is-active abr-crm-aster.service)"

set -a
source /opt/abr-crm-aster/.env
set +a

echo "PSQL=$(command -v psql)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "SELECT 'PING',1"
echo "PSQL_PING_DONE"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'DATABASE',current_database(),current_user,(SELECT count(*) FROM contacts),(SELECT count(*) FROM production_import_lines)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'CONTACT_STATUS',status,count(*) FROM contacts GROUP BY status ORDER BY status"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'SEGMENT',coalesce(nullif(raw_data->'import_metrics'->>'segment',''),'SEM SEGMENT'),count(*) FROM contacts WHERE status<>'prospect' GROUP BY 2 ORDER BY 3 DESC LIMIT 15"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'PRODUCT',coalesce(record_data->>'item',record_data->>'product',record_data->>'description'),count(*) FROM production_import_lines WHERE coalesce(record_data->>'item',record_data->>'product',record_data->>'description') IS NOT NULL GROUP BY 2 ORDER BY 3 DESC LIMIT 15"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'REVENUE',count(*),min(revenue),percentile_cont(0.25) within group(order by revenue),percentile_cont(0.5) within group(order by revenue),percentile_cont(0.75) within group(order by revenue),max(revenue) FROM (SELECT contact_id,sum(coalesce(nullif(record_data->>'amount','')::numeric,0)) revenue FROM production_import_lines GROUP BY contact_id) totals"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'BOT_FLOW',status,trigger_type,count(*) FROM crm_bot_flows GROUP BY status,trigger_type ORDER BY status,trigger_type"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -F '|' -Atc "SELECT 'BOT_EXECUTION',status,count(*) FROM crm_bot_executions GROUP BY status ORDER BY status"
