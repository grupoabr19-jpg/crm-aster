#!/usr/bin/env bash
set -euo pipefail
systemctl show abr-crm-prospect-discovery.service -p ActiveState -p SubState -p MainPID -p MemoryCurrent -p CPUUsageNSec
find /opt/abr-crm-aster/discovery-work -maxdepth 2 -type f -printf '%s %p\n' 2>/dev/null | sort -nr | head -n 10 || true
df -h /opt/abr-crm-aster
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -P pager=off -c "SELECT id,status,snapshot_date,known_customers,target_cnaes,regional_companies,prospects_created,prospects_updated,opportunities_created,started_at,completed_at,left(coalesce(error_message,''),160) error FROM radar_prospect_discovery_runs ORDER BY started_at DESC LIMIT 3;"
journalctl -u abr-crm-prospect-discovery.service -n 15 --no-pager
