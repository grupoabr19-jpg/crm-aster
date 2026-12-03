#!/usr/bin/env bash
set -euo pipefail
journalctl -u abr-crm-aster.service --since '15 minutes ago' --no-pager | tail -n 120
