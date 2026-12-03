#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/radar-map-payload-20261130-0835-backend.zip \
  /opt/abr-crm-aster/radar-map-payload-20261130-0835-frontend.zip \
  radar-map-payload-20261130-0835 \
  62ca82f3243c7e182e944fec2fa68b0cb9b8a993389b9284840e3b60ce23d89e \
  2cdfcf5e14591f8de81ce54aaaad582bf271562e8fc402423fec8c4ec530e1a6 \
  index-xhp9FV6I.js
current=/opt/abr-crm-aster/current
grep -aF 'mapCustomerColumns' "$current/index.cjs" >/dev/null || grep -aF 'location_accuracy' "$current/index.cjs" >/dev/null
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/radar-map-payload-20261130-0835'
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
