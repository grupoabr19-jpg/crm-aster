#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/abr-crm-aster
release=conversations-ai-team-20261202-1118
backend_archive="$root/$release-backend.zip"
frontend_archive="$root/$release-frontend.zip"
backend_checksum=D844A491724B7CE1F0B06A0E2DFC0F299D8E65E1EB38E38356EADC5028B13E04
frontend_checksum=5FF45622060AB5499C12058B33BC2AB0EC72D9701BE6187C4E178F15C054CAF3
expected_asset=index-C5Q7EX7v.js
domain=https://grupoabr.agenciaverticale.com.br

test ! -e "$root/releases/$release"
set -a
source "$root/.env"
set +a

backup="$root/backups/daily/crm-pre-$release-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump "$DATABASE_URL" --format=custom --file="$backup"
pg_restore --list "$backup" >/dev/null
printf 'backup=%s bytes=%s\n' "$backup" "$(stat -c %s "$backup")"

db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
{
  cat "$root/0036_bot_trigger_idempotency_and_off_hours.sql"
  printf '\n'
  cat "$root/0037_team_departments.sql"
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 --single-transaction

department_count=$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM crm_departments WHERE lower(name) IN ('comercial','financeiro','marketing') OR name IN (convert_from(decode('47657374c3a36f','hex'),'UTF8'),convert_from(decode('457870656469c3a7c3a36f','hex'),'UTF8'),convert_from(decode('4c6f67c3ad7374696361','hex'),'UTF8'))")
test "$department_count" = 6
flow_count=$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM crm_bot_flows WHERE name LIKE 'Resposta%' AND status='published' AND trigger_type='outside_hours'")
test "$flow_count" = 1

bash "$root/publish-components-vm.sh" \
  "$backend_archive" \
  "$frontend_archive" \
  "$release" \
  "$backend_checksum" \
  "$frontend_checksum" \
  "$expected_asset"

test "$(readlink -f "$root/current")" = "$root/releases/$release"
health=$(curl -fsS --max-time 20 "$domain/api/health")
grep -Fq '"status":"ok"' <<<"$health"
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
systemctl is-active --quiet abr-crm-aster.service
printf '%s\n' "$health"
