#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster
/usr/local/bin/node profile-check.cjs
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/perfil-cliente-20261129-1655.zip \
  perfil-cliente-20261129-1655 \
  a3e3ad899dd468bce0639718acec1772150d425422bbde472e1018a4381b0c6e \
  index-DhM7PCdG.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node profile-check.cjs
grep -aF 'profile-timeline' dist/public/assets/index-DhM7PCdG.js >/dev/null
grep -aF 'Compras identificadas' dist/public/assets/index-DhM7PCdG.js >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-DhM7PCdG.js' >/dev/null
printf '\nPerfil e linha do tempo publicados e verificados.\n'
