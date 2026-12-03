#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
printf '%s\n' "$DATABASE_URL" | sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#'
/usr/bin/psql "$DATABASE_URL" -tAc 'select email, password_hash is not null from users limit 2'
