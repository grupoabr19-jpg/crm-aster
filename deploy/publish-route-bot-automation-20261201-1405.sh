#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/route-bot-automation-20261201-1405-backend.zip \
  /opt/abr-crm-aster/route-bot-automation-20261201-1405-frontend.zip \
  route-bot-automation-20261201-1405 \
  AD4C21F9219896B3FE4008B840B61D29BF5FAB19832CBFC9AA5453A1F5C4F75F \
  A03FAF08B56013EBE41865BB8509B10372BF740742EB3991E7CB4841D5E737FE \
  index-CN4UwF9F.js
test "$(readlink -f /opt/abr-crm-aster/current)" = '/opt/abr-crm-aster/releases/route-bot-automation-20261201-1405'
grep -aF 'latitude BETWEEN' /opt/abr-crm-aster/current/index.cjs >/dev/null
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
systemctl is-active --quiet abr-crm-aster.service
