#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0755-backend.zip \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0755-frontend.zip \
  geocoding-addresses-20261130-0755 \
  786785cd415af6f4942531f663dd6393862c938b71734da777fa61b28f9b279d \
  0d93c6c62717db84c29be759817d3002e195b89807f8e615c8efce428e6809f2 \
  index-CHYovOds.js

current=/opt/abr-crm-aster/current
grep -aF 'contacts.address_geocoding' "$current/index.cjs" >/dev/null
grep -aF 'BrasilAPI CEP v2' "$current/index.cjs" >/dev/null
health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/geocoding-addresses-20261130-0755'
printf '%s\nRelease ativa: %s\n' "$health" "$(readlink -f "$current")"
