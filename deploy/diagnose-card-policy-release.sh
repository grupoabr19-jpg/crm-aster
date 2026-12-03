#!/usr/bin/env bash
set -euo pipefail
printf 'release=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
systemctl is-active abr-crm-prospect-discovery.timer || true
curl -sS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health || true
printf '\n'
printf 'frontend='
curl -sS --max-time 10 https://grupoabr.agenciaverticale.com.br/ | grep -oE 'index-[A-Za-z0-9_-]+\.js' | head -n1 || true
journalctl -u abr-crm-aster.service -n 100 --no-pager
printf '\nworker_card_insert='
grep -aFc 'INSERT INTO crm_opportunities' /opt/abr-crm-aster/prospect-discovery/scripts/crm_prospect_discovery.py || true
