#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/radar-map-api-hotfix-20261130-0831-backend.zip \
  /opt/abr-crm-aster/radar-map-api-hotfix-20261130-0831-frontend.zip \
  radar-map-api-hotfix-20261130-0831 \
  2dd704ae08158a8c07f349a8aa74e9fed8233219738bf814ae6e9bda77d44fd6 \
  36e170e882d4b366ff4cd756c6654bc21858b64d83329e81a5d92a7d7eb4d679 \
  index-xhp9FV6I.js

current=/opt/abr-crm-aster/current
! grep -aF 'c.portfolio_seller' "$current/index.cjs" >/dev/null
grep -aF 'c.owner_name' "$current/index.cjs" >/dev/null
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/radar-map-api-hotfix-20261130-0831'
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
