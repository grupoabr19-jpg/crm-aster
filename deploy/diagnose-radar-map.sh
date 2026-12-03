#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO',status,(inactive_since IS NOT NULL)::text,count(*)::text,count(DISTINCT (latitude,longitude))::text,
 min(last_purchase_at)::date::text,max(last_purchase_at)::date::text,count(last_purchase_at)::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'
GROUP BY status,(inactive_since IS NOT NULL) ORDER BY status"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO_SOURCE',coalesce(source_kind,''),coalesce(raw_data->'import_metrics'->>'purchases',''),count(*)::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'
GROUP BY source_kind,raw_data->'import_metrics'->>'purchases' ORDER BY count(*) DESC LIMIT 20"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'STATE',state,status,count(*)::text FROM contacts
WHERE status<>'prospect' GROUP BY state,status ORDER BY state,status"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'NORTH_ACTIVE',display_name,external_code,city,state,last_purchase_at::date::text,
 coalesce(raw_data->'import_metrics'->>'purchases',''),coalesce(region_name,''),coalesce(owner_name,''),latitude::text,longitude::text
FROM contacts WHERE status='active' AND latitude > -15 ORDER BY latitude DESC LIMIT 30"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'NORTH_REGION',coalesce(region_name,''),count(*)::text,count(*) FILTER (WHERE last_purchase_at IS NOT NULL)::text
FROM contacts WHERE status='active' AND latitude > -15 GROUP BY region_name ORDER BY count(*) DESC"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO_REGION',coalesce(region_name,''),status,count(*)::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'
GROUP BY region_name,status ORDER BY count(*) DESC LIMIT 30"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'RUN',config->>'fileName',config->>'sheet',config->>'mode',status,total_rows::text,created_at::text,
 config->'mapping'::text FROM spreadsheet_runs ORDER BY created_at DESC LIMIT 12"
