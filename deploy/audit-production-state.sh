#!/usr/bin/env bash
set -euo pipefail

printf 'release=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
systemctl is-active abr-crm-aster.service abr-crm-backup.timer abr-crm-healthcheck.timer abr-crm-prospect-discovery.timer
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
printf '\nfrontend_asset='
curl -fsS --max-time 10 https://grupoabr.agenciaverticale.com.br/ | grep -oE 'index-[A-Za-z0-9_-]+\.js' | head -n1

set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -P pager=off <<'SQL'
SELECT count(*) AS contacts,
       count(*) FILTER (WHERE status = 'active') AS active,
       count(*) FILTER (WHERE status = 'inactive') AS inactive,
       count(*) FILTER (WHERE status = 'prospect') AS prospects,
       count(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL) AS geolocated,
       count(*) FILTER (WHERE lower(sales_channel) = 'retail') AS retail,
       count(*) FILTER (WHERE lower(sales_channel) = 'wholesale') AS wholesale
FROM contacts;
SELECT coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS accuracy,
       count(*) FROM contacts GROUP BY 1 ORDER BY 2 DESC;
SELECT coalesce(sales_channel,'(sem canal)') AS sales_channel,count(*)
FROM contacts GROUP BY 1 ORDER BY 2 DESC;
SELECT count(*) AS regions FROM commercial_regions;
SELECT count(*) AS mapped_cities FROM commercial_region_cities;
SELECT status,snapshot_date,known_customers,target_cnaes,regional_companies,
       prospects_created,prospects_updated,opportunities_created,started_at,completed_at
FROM radar_prospect_discovery_runs ORDER BY started_at DESC LIMIT 1;
SQL

latest_backup=$(find /opt/abr-crm-aster/backups/daily -maxdepth 1 -type f -name 'crm-*.dump' -printf '%T@ %p\n' | sort -nr | head -n1 | cut -d' ' -f2-)
test -n "$latest_backup" -a -s "$latest_backup"
pg_restore --list "$latest_backup" >/dev/null
printf 'backup=%s size=%s\n' "$latest_backup" "$(stat -c %s "$latest_backup")"
systemctl list-timers --all abr-crm-backup.timer abr-crm-healthcheck.timer abr-crm-prospect-discovery.timer --no-pager
