set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-import-batches-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then
  pg_dump "$DATABASE_URL" --format=custom --file="$backup"
fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0020_spreadsheet_runs.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON spreadsheet_runs,spreadsheet_chunks,spreadsheet_failures,spreadsheet_row_targets,production_import_lines,imported_form_responses TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc 'SELECT count(*) FROM spreadsheet_runs'
printf 'Backup conferido e migração aplicada.\n'
