#!/usr/bin/env bash
set -euo pipefail
domain=https://grupoabr.agenciaverticale.com.br
printf 'release=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
systemctl is-active abr-crm-aster.service abr-crm-backup.timer abr-crm-healthcheck.timer abr-crm-prospect-discovery.timer
systemctl show abr-crm-aster.service -p User -p NoNewPrivileges -p PrivateTmp -p ProtectSystem -p ProtectHome -p Restart -p NRestarts -p MemoryCurrent
health=$(curl -fsS --max-time 20 "$domain/api/health")
printf 'health=%s\n' "$health"
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
home=$(curl -fsS "$domain/")
grep -Fq 'index-CHYovOds.js' <<<"$home"
for endpoint in /api/radar/dashboard /api/radar/prospects /api/trpc/operations.detailedReports /api/trpc/ai.providerStatus; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' "$domain$endpoint")
  printf '%s=%s\n' "$endpoint" "$code"
  [[ $code == 401 || $code == 400 ]]
done
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -P pager=off -c "SELECT (SELECT count(*) FROM crm_audit_log) audit_events,(SELECT count(*) FROM contacts) contacts,(SELECT count(*) FROM contacts WHERE status='prospect') prospects,(SELECT count(*) FROM radar_prospect_discovery_runs) discovery_runs;"
latest_backup=$(find /opt/abr-crm-aster/backups/daily -maxdepth 1 -type f -name 'crm-*.dump' -printf '%T@ %p\n' | sort -nr | head -n1 | cut -d' ' -f2-)
test -s "$latest_backup"; pg_restore --list "$latest_backup" >/dev/null
printf 'backup=%s bytes=%s\n' "$latest_backup" "$(stat -c %s "$latest_backup")"
journalctl -u abr-crm-aster.service -n 20 --no-pager
