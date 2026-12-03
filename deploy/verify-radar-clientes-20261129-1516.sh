#!/usr/bin/env bash
set -euo pipefail
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/radar-clientes-20261129-1520"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-BL9GGWBs.js' >/dev/null
grep -aF 'Buscar cliente por nome' /opt/abr-crm-aster/current/dist/public/assets/index-BL9GGWBs.js >/dev/null
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'MAP',count(*)::text,
 count(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL)::text,
 count(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND NOT(status='inactive' OR inactive_since IS NOT NULL))::text,
 count(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND (status='inactive' OR inactive_since IS NOT NULL))::text,
 count(*) FILTER (WHERE latitude IS NULL AND nullif(trim(city),'') IS NOT NULL AND nullif(trim(state),'') IS NOT NULL)::text
FROM contacts WHERE status <> 'prospect'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'SAMPLE',display_name,external_code,coalesce(cnpj,''),city,state,status,latitude::text,longitude::text
FROM contacts WHERE latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY updated_at DESC LIMIT 5"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'UNMATCHED',city,state,count(*)::text
FROM contacts WHERE latitude IS NULL AND longitude IS NULL
 AND nullif(trim(city),'') IS NOT NULL AND nullif(trim(state),'') IS NOT NULL
GROUP BY city,state ORDER BY count(*) DESC,city LIMIT 30"
journalctl -u abr-crm-aster.service --since '10 minutes ago' --no-pager | grep -E 'Contact geocoding|Server listening' | tail -n 10
