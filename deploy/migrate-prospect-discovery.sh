#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
backup=/opt/abr-crm-aster/backups/before-prospect-discovery-20261130.dump
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"; pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0032_prospect_discovery.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON radar_prospect_discovery_runs TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_name='radar_prospect_discovery_runs'" | grep -Fx 1
