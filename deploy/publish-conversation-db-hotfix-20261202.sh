#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/abr-crm-aster
release=conversations-evolution-db-fix-20261202-1445
backend_archive="$root/backend.zip"
frontend_archive="$root/frontend.zip"
backend_checksum=6687FEAF6E6B63DC313CDB5682DB1D8BFA711EA2F56BEB1603670FFAA9E91ED7
frontend_checksum=1C1A33854598BC75824D136A0CDEDECB07806F93111B5DA605A87F442FF008EA
expected_asset=index-C5Q7EX7v.js

partial_release="$root/releases/$release"
if [[ -d "$partial_release" ]]; then
  test "$(readlink -f "$root/current")" != "$partial_release"
  test ! -f "$partial_release/index.cjs"
  test -f "$partial_release/dist/public/assets/$expected_asset"
  rm -r -- /opt/abr-crm-aster/releases/conversations-evolution-db-fix-20261202-1445
fi
test ! -e "$root/releases/$release"
set -a
source "$root/.env"
set +a

backup="$root/backups/daily/crm-pre-$release-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump "$DATABASE_URL" --format=custom --file="$backup"
pg_restore --list "$backup" >/dev/null
printf 'verified_backup_bytes=%s\n' "$(stat -c %s "$backup")"

trap 'rm -f -- "$backend_archive" "$frontend_archive"' EXIT
bash "$root/publish-components-vm.sh" \
  "$backend_archive" \
  "$frontend_archive" \
  "$release" \
  "$backend_checksum" \
  "$frontend_checksum" \
  "$expected_asset"

current="$root/current/index.cjs"
grep -aFq 'phone::text=$1::text' "$current"
grep -aFq '$2::varchar(40)' "$current"
test "$(readlink -f "$root/current")" = "$root/releases/$release"
systemctl is-active --quiet abr-crm-aster.service
printf 'active_release=%s\n' "$(readlink -f "$root/current")"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
printf '\n'
