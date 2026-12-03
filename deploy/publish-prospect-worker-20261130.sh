#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-prospect-discovery.sh
bash /opt/abr-crm-aster/install-prospect-discovery.sh
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -tAc "SELECT count(*) FROM radar_cnae_curations WHERE review_status='approved'; SELECT count(*) FROM commercial_region_cities;"
printf 'Worker de descoberta instalado e preflight concluído.\n'
