#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-route-leads-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then
  pg_dump "$DATABASE_URL" --format=custom --file="$backup"
fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
cat /opt/abr-crm-aster/0023_route_leads_and_visit_outcomes.sql | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='radar_visits' AND column_name IN ('route_stop_id','opportunity_id','sale_outcome','loss_reason','photo_data')" | grep -Fx 5
printf 'Backup conferido e migração de rota, leads e visitas aplicada.\n'
