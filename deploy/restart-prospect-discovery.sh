#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/install-prospect-discovery.sh
/opt/abr-crm-aster/prospect-discovery/.venv/bin/python -m py_compile \
  /opt/abr-crm-aster/prospect-discovery/scripts/discover_prospects.py \
  /opt/abr-crm-aster/prospect-discovery/scripts/crm_prospect_discovery.py \
  /opt/abr-crm-aster/prospect-discovery/scripts/cnae_utils.py
sudo -n systemctl reset-failed abr-crm-prospect-discovery.service || true
sudo -n systemctl start --no-block abr-crm-prospect-discovery.service
sleep 3
systemctl show abr-crm-prospect-discovery.service \
  -p ActiveState -p SubState -p MainPID -p MemoryCurrent
journalctl -u abr-crm-prospect-discovery.service -n 8 --no-pager
