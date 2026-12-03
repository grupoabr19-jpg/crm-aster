#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${BACKUP_DIR:?Informe o diretório privado de backups}"
: "${PGDATABASE:?Informe o nome do banco em PGDATABASE}"

mkdir -p -- "$BACKUP_DIR"
temp_file=$(mktemp "$BACKUP_DIR/.crm-XXXXXXXX")
trap 'rm -f -- "$temp_file"' EXIT

pg_dump --no-password --format=custom --file="$temp_file"
pg_restore --list "$temp_file" >/dev/null

suffix=${temp_file##*-}
archive="$BACKUP_DIR/crm-$(date -u +%Y%m%dT%H%M%SZ)-$suffix.dump"
mv -- "$temp_file" "$archive"
printf '%s\n' "$archive"
