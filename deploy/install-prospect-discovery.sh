#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/abr-crm-aster/prospect-discovery
mkdir -p "$root/scripts" /opt/abr-crm-aster/discovery-work
install -m 0600 /opt/abr-crm-aster/discover_prospects.py "$root/scripts/discover_prospects.py"
install -m 0600 /opt/abr-crm-aster/crm_prospect_discovery.py "$root/scripts/crm_prospect_discovery.py"
install -m 0600 /opt/abr-crm-aster/cnae_utils.py "$root/scripts/cnae_utils.py"
install -m 0600 /opt/abr-crm-aster/cnae_curation.py "$root/scripts/cnae_curation.py"
touch "$root/scripts/__init__.py"
if [[ ! -x "$root/.venv/bin/python" ]]; then python3 -m venv "$root/.venv"; fi
"$root/.venv/bin/pip" install --disable-pip-version-check --no-cache-dir 'psycopg[binary]>=3.2,<4' 'requests>=2.32,<3' 'certifi>=2025.1'
if ! grep -q '^RFB_SHARE_TOKEN=' /opt/abr-crm-aster/.env; then printf '\nRFB_SHARE_TOKEN=%s\n' 'YggdBLfdninEJX9' >> /opt/abr-crm-aster/.env; fi
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-prospect-discovery.service /etc/systemd/system/abr-crm-prospect-discovery.service
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-prospect-discovery.timer /etc/systemd/system/abr-crm-prospect-discovery.timer
sudo -n systemctl daemon-reload
sudo -n systemctl enable --now abr-crm-prospect-discovery.timer
set -a; source /opt/abr-crm-aster/.env; set +a
DISCOVERY_PREFLIGHT=1 "$root/.venv/bin/python" "$root/scripts/discover_prospects.py"
systemctl is-active abr-crm-prospect-discovery.timer
systemctl list-timers --all abr-crm-prospect-discovery.timer --no-pager
