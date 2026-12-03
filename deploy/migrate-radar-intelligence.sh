#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-radar-intelligence-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0025_radar_intelligence.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON radar_cnae_curations,radar_macro_segments,radar_micro_segments,radar_cnae_segment_mappings TO :"app_role";\n'
  printf 'GRANT USAGE,SELECT ON SEQUENCE radar_macro_segments_id_seq,radar_micro_segments_id_seq TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('radar_cnae_curations','radar_macro_segments','radar_micro_segments','radar_cnae_segment_mappings')" | grep -Fx 4
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
INSERT INTO radar_macro_segments(name) VALUES('VALIDATION ROLLBACK') ON CONFLICT(name) DO UPDATE SET name=excluded.name;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM radar_macro_segments WHERE name='VALIDATION ROLLBACK') THEN RAISE EXCEPTION 'radar schema validation failed'; END IF; END $$;
ROLLBACK;
SQL
printf 'Migração de inteligência do Radar validada.\n'
