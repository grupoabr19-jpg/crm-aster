#!/usr/bin/env bash
set -euo pipefail
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/radar-ponto-cliente-20261129-1600"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-BKZAnb4R.js' >/dev/null
grep -aF 'stableOffset' /opt/abr-crm-aster/current/dist/public/assets/index-BKZAnb4R.js >/dev/null
grep -aF 'radius:3.5' /opt/abr-crm-aster/current/dist/public/assets/index-BKZAnb4R.js >/dev/null
printf '\nrelease=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
