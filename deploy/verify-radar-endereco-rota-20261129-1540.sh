#!/usr/bin/env bash
set -euo pipefail
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/radar-endereco-rota-20261129-1540"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-DBg7BYfp.js' >/dev/null
grep -aF 'municipality_center' /opt/abr-crm-aster/current/dist/public/assets/index-DBg7BYfp.js >/dev/null
printf '\nrelease=%s\n' "$(readlink -f /opt/abr-crm-aster/current)"
