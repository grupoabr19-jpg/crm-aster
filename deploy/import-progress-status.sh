set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'RUN',id::text,config->>'fileName',config->>'sheet',config->>'mode',status,total_rows::text,
       (SELECT count(*)::text FROM spreadsheet_chunks c WHERE c.run_id=r.id),total_chunks::text,
       actor,created_at::text
FROM spreadsheet_runs r ORDER BY created_at DESC LIMIT 10"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'TOTALS',count(*)::text,
       count(*) FILTER (WHERE nullif(trim(external_code),'') IS NOT NULL)::text,
       count(*) FILTER (WHERE nullif(trim(cnpj),'') IS NOT NULL)::text,
       count(*) FILTER (WHERE status='inactive' OR inactive_since IS NOT NULL)::text,
       count(*) FILTER (WHERE nullif(trim(owner_name),'') IS NOT NULL)::text,
       count(*) FILTER (WHERE nullif(trim(region_name),'') IS NOT NULL)::text,
       count(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL)::text
FROM contacts"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "SELECT 'ORDERS',count(DISTINCT order_number)::text,count(*)::text,count(DISTINCT contact_id)::text FROM production_import_lines"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "SELECT 'ROUTES',count(*)::text,(SELECT count(*)::text FROM commercial_regions),(SELECT count(*)::text FROM radar_routes) FROM radar_route_stops"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "SELECT 'RESPONSES',count(*)::text FROM imported_form_responses"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'RESULT',r.id::text,
 coalesce(sum((c.result->'counts'->>'processed')::int),0)::text,
 coalesce(sum((c.result->'counts'->>'updated')::int),0)::text,
 coalesce(sum((c.result->'counts'->>'rejected')::int),0)::text,
 coalesce(sum((c.result->'counts'->>'unmatched')::int),0)::text,
 coalesce(sum((c.result->'counts'->>'conflicts')::int),0)::text,
 coalesce(sum((c.result->'counts'->>'ordersValidated')::int),0)::text
FROM spreadsheet_runs r LEFT JOIN spreadsheet_chunks c ON c.run_id=r.id
GROUP BY r.id,r.created_at ORDER BY r.created_at DESC LIMIT 10"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
WITH issues AS (
 SELECT issue->>'kind' kind,issue->>'message' message
 FROM spreadsheet_chunks c CROSS JOIN LATERAL jsonb_array_elements(c.result->'issues') issue
 WHERE c.run_id=(SELECT id FROM spreadsheet_runs ORDER BY created_at DESC LIMIT 1)
)
SELECT 'ISSUE',kind,message,count(*)::text FROM issues GROUP BY kind,message ORDER BY count(*) DESC LIMIT 10"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'CONFIG',config->>'fileName',config->>'sheet',config->>'mode',config->'mapping'::text
FROM spreadsheet_runs ORDER BY created_at DESC LIMIT 1"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'BILLING_CONFIG',config->>'fileName',config->>'sheet',config->'mapping'::text
FROM spreadsheet_runs WHERE config->>'mode'='billing' ORDER BY created_at DESC LIMIT 1"
