#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-production-hardening-20261130.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0031_audit_log.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON crm_audit_log TO :"app_role";\n'
  printf 'GRANT USAGE,SELECT ON SEQUENCE crm_audit_log_id_seq TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.tables WHERE table_name='crm_audit_log'" | grep -Fx 1
printf 'Migração de auditoria validada.\n'
