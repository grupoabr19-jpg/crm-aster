#!/usr/bin/env bash
set -euo pipefail
if systemctl is-active --quiet abr-crm-prospect-discovery.service; then
  echo 'already-running'
else
  sudo -n systemctl start --no-block abr-crm-prospect-discovery.service
fi
sleep 3
systemctl status abr-crm-prospect-discovery.service --no-pager -l || true
journalctl -u abr-crm-prospect-discovery.service -n 20 --no-pager
df -h /opt/abr-crm-aster
