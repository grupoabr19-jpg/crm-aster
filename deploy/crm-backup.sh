#!/usr/bin/env bash
set -euo pipefail
umask 077
exec 9>/opt/abr-crm-aster/backups/.backup.lock
flock -n 9 || exit 0
set -a
source /opt/abr-crm-aster/.env
set +a
backup_dir=/opt/abr-crm-aster/backups/daily
mkdir -p "$backup_dir"
temp=$(mktemp "$backup_dir/.crm-XXXXXXXX.dump")
trap 'rm -f -- "$temp"' EXIT
pg_dump "$DATABASE_URL" --format=custom --file="$temp"
pg_restore --list "$temp" >/dev/null
archive="$backup_dir/crm-$(date -u +%Y%m%dT%H%M%SZ).dump"
mv -- "$temp" "$archive"
trap - EXIT
find "$backup_dir" -maxdepth 1 -type f -name 'crm-*.dump' -mtime +14 -delete
printf '{"event":"backup.completed","file":"%s","bytes":%s}\n' "$archive" "$(stat -c %s "$archive")"
