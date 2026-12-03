#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-post-sale-reactivation-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0029_post_sale_and_reactivation.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON crm_campaign_dispatches TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.tables WHERE table_name='crm_campaign_dispatches'" | grep -Fx 1
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='crm_orders' AND column_name IN ('invoice_number','invoice_issued_at','shipment_tracking','shipped_at','delivery_notes')" | grep -Fx 5
printf 'Migração de pós-venda e reativação validada.\n'
