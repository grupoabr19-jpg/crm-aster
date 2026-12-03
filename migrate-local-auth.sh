#!/usr/bin/env bash
set -euo pipefail
DB_PASSWORD=$(sudo awk -F= '/^DATABASE_PASSWORD=/{print $2}' /opt/evolution/credentials.env 2>/dev/null || true)
SECRET=$(/usr/local/bin/node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
ENV_FILE=/opt/abr-crm-aster/.env
if grep -q '^SESSION_SECRET=' "$ENV_FILE"; then sed -i "s#^SESSION_SECRET=.*#SESSION_SECRET=$SECRET#" "$ENV_FILE"; else printf '\nSESSION_SECRET=%s\n' "$SECRET" >> "$ENV_FILE"; fi
chmod 600 "$ENV_FILE"
sudo -u postgres psql -d crm_aster -f /tmp/0002_local_auth.sql
