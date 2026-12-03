#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-route-lifecycle-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0026_route_lifecycle.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON radar_route_events TO :"app_role";\n'
  printf 'GRANT USAGE,SELECT ON SEQUENCE radar_route_events_id_seq TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='radar_routes' AND column_name IN ('start_time','default_visit_duration_minutes','cancel_reason','completed_at')" | grep -Fx 4
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
WITH org AS (SELECT id FROM organizations ORDER BY created_at LIMIT 1),
route AS (INSERT INTO radar_routes(organization_id,name,route_date,status,start_time,default_visit_duration_minutes)
  SELECT id,'VALIDATION ROUTE ROLLBACK',current_date,'draft','07:30',45 FROM org RETURNING id)
INSERT INTO radar_route_events(route_id,event_type,new_status,created_by) SELECT id,'validation','draft','deploy' FROM route;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM radar_route_events WHERE event_type='validation') THEN RAISE EXCEPTION 'route lifecycle validation failed'; END IF; END $$;
ROLLBACK;
SQL
printf 'Migração do ciclo de rotas validada.\n'
