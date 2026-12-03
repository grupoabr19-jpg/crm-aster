#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-audit-log.sh
bash /opt/abr-crm-aster/install-production-ops.sh
bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/production-final-20261130-0740-backend.zip \
  /opt/abr-crm-aster/production-final-20261130-0740-frontend.zip \
  production-final-20261130-0740 \
  aaca9b4c995f187079e7f2de3f8a9a95d6b152f33193bcee4f420a5836420a57 \
  4903c97984c0e3b1edae35eb58e2a78d416e41d2a9bac799182570bd3101d40a \
  index-CHYovOds.js
sudo -n systemctl start abr-crm-backup.timer abr-crm-healthcheck.timer
sudo -n systemctl start abr-crm-backup.service
sudo -n systemctl start abr-crm-healthcheck.service
health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"status":"ok"' <<<"$health"
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -aF 'Muitas tentativas' /opt/abr-crm-aster/current/index.cjs >/dev/null
grep -aF 'crm_audit_log' /opt/abr-crm-aster/current/index.cjs >/dev/null
grep -aF 'Faturamento por produto' /opt/abr-crm-aster/current/dist/public/assets/index-CHYovOds.js >/dev/null
curl -fsS -X POST -H 'content-type: application/json' --data '{"json":null}' https://grupoabr.agenciaverticale.com.br/api/trpc/auth.logout >/dev/null
sleep 2
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM crm_audit_log WHERE action='auth.logout'" | grep -Eq '^[1-9][0-9]*$'
latest_backup=$(find /opt/abr-crm-aster/backups/daily -maxdepth 1 -type f -name 'crm-*.dump' -printf '%T@ %p\n' | sort -nr | head -n1 | cut -d' ' -f2-)
test -n "$latest_backup" -a -s "$latest_backup"
pg_restore --list "$latest_backup" >/dev/null
systemctl is-active --quiet abr-crm-aster.service abr-crm-backup.timer abr-crm-healthcheck.timer
systemctl list-timers --all abr-crm-backup.timer abr-crm-healthcheck.timer --no-pager
printf '%s\nBackup validado: %s\nProdução final validada.\n' "$health" "$latest_backup"
