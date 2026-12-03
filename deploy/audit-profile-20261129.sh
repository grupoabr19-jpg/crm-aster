#!/usr/bin/env bash
set -euo pipefail
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/perfil-cliente-20261129-1655"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-DhM7PCdG.js' >/dev/null
grep -aF 'profile-timeline' /opt/abr-crm-aster/current/dist/public/assets/index-DhM7PCdG.js >/dev/null
grep -aF 'Compras identificadas' /opt/abr-crm-aster/current/dist/public/assets/index-DhM7PCdG.js >/dev/null
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster/current
/usr/local/bin/node profile-check.cjs
printf '\nPerfil publicado e saudável.\n'
