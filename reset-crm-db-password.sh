#!/usr/bin/env bash
set -euo pipefail
PASS=$(/usr/local/bin/node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
sudo -u postgres psql -d postgres -v ON_ERROR_STOP=1 -c "ALTER ROLE crm_user PASSWORD '$PASS';"
ENV_FILE=/opt/abr-crm-aster/.env
sed -i -E "s#(postgresql://crm_user:)[^@]+@#\\1${PASS}@#" "$ENV_FILE"
chmod 600 "$ENV_FILE"
PGPASSWORD="$PASS" /usr/bin/psql -h 127.0.0.1 -U crm_user -d crm_aster -tAc 'select 1'
