#!/usr/bin/env bash
set -euo pipefail
sudo -n systemctl stop abr-crm-prospect-discovery.service
systemctl show abr-crm-prospect-discovery.service -p ActiveState -p SubState -p Result
find /opt/abr-crm-aster/discovery-work -mindepth 1 -maxdepth 2 -type f -printf '%s %p\n' 2>/dev/null | sort -nr | head -n 10 || true
df -h /opt/abr-crm-aster
