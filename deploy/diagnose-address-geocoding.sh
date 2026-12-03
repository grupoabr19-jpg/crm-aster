#!/usr/bin/env bash
set -euo pipefail
printf 'ENV_KEYS\n'
cut -d= -f1 /opt/abr-crm-aster/.env | grep -E 'MAP|GOOGLE|GEOCOD|BRASIL|HERE|MAPBOX' || true
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'COVERAGE',count(*)::text,
 count(*) FILTER (WHERE nullif(trim(postal_code),'') IS NOT NULL)::text,
 count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL)::text,
 count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL AND nullif(trim(city),'') IS NOT NULL AND nullif(trim(state),'') IS NOT NULL)::text,
 count(DISTINCT regexp_replace(coalesce(postal_code,''),'[^0-9]','','g')) FILTER (WHERE nullif(trim(postal_code),'') IS NOT NULL)::text,
 count(DISTINCT (address,city,state,postal_code)) FILTER (WHERE nullif(trim(address),'') IS NOT NULL)::text
FROM contacts WHERE status<>'prospect'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO_COVERAGE',count(*)::text,
 count(*) FILTER (WHERE nullif(trim(postal_code),'') IS NOT NULL)::text,
 count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL)::text,
 count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL AND nullif(trim(postal_code),'') IS NOT NULL)::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO_CEP',regexp_replace(postal_code,'[^0-9]','','g'),count(*)::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'
 AND nullif(trim(postal_code),'') IS NOT NULL
GROUP BY regexp_replace(postal_code,'[^0-9]','','g') ORDER BY count(*) DESC LIMIT 15"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'SAMPLE',display_name,coalesce(address,''),coalesce(postal_code,''),city,state
FROM contacts WHERE nullif(trim(address),'') IS NOT NULL ORDER BY updated_at DESC LIMIT 8"
