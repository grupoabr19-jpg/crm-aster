#!/usr/bin/env bash
set -euo pipefail
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/radar-mapa-cidades-20261129-1531"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-C2pVyCKs.js' >/dev/null
grep -aF 'Contagem agrupada no centro' /opt/abr-crm-aster/current/dist/public/assets/index-C2pVyCKs.js >/dev/null
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'CLASSIFICATION',
 count(*) FILTER (WHERE status='inactive' OR inactive_since IS NOT NULL)::text,
 count(*) FILTER (WHERE status='active' AND (last_purchase_at IS NOT NULL OR reactivation_status='reactivated'))::text,
 count(*) FILTER (WHERE NOT(status='inactive' OR inactive_since IS NOT NULL)
   AND NOT(status='active' AND (last_purchase_at IS NOT NULL OR reactivation_status='reactivated')))::text
FROM contacts WHERE status<>'prospect'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'POUSO_ALEGRE',count(*)::text,
 count(*) FILTER (WHERE status='inactive' OR inactive_since IS NOT NULL)::text,
 count(*) FILTER (WHERE status='active' AND (last_purchase_at IS NOT NULL OR reactivation_status='reactivated'))::text,
 count(*) FILTER (WHERE NOT(status='inactive' OR inactive_since IS NOT NULL)
   AND NOT(status='active' AND (last_purchase_at IS NOT NULL OR reactivation_status='reactivated')))::text,
 count(DISTINCT (latitude,longitude))::text
FROM contacts WHERE crm_import_key(city)=crm_import_key('Pouso Alegre') AND state='MG'"
