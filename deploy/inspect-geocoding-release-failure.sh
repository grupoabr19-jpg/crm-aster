#!/usr/bin/env bash
set -euo pipefail
printf 'current=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p Result -p NRestarts -p ExecMainStatus
journalctl -u abr-crm-aster.service --since '10 minutes ago' --no-pager
find /opt/abr-crm-aster/releases/geocoding-addresses-20261130-0805 -maxdepth 2 -type f -printf '%p %s\n' 2>/dev/null || true
curl -sS --max-time 20 -i https://grupoabr.agenciaverticale.com.br/api/health | head -n 20
