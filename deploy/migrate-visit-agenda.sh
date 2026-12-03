#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-visit-agenda-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
cat /opt/abr-crm-aster/0027_visit_agenda_and_arrival.sql | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='radar_route_stops' AND column_name IN ('arrived_at','arrival_latitude','arrival_longitude','arrival_accuracy','arrival_by')" | grep -Fx 5
printf 'Migração da agenda e confirmação de chegada validada.\n'
