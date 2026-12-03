set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-line-identity-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
before=$(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc 'SELECT count(*) FROM production_import_lines')
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
cat /opt/abr-crm-aster/0021_production_line_identity.sql | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 --single-transaction
after=$(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc 'SELECT count(*) FROM production_import_lines')
test "$before" = "$after"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*)=count(DISTINCT (organization_id,order_number,line_key)) FROM production_import_lines" | grep -Fqx t
printf 'Identidade das linhas migrada; %s registros preservados.\n' "$after"
