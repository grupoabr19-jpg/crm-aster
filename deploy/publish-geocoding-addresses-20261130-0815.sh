#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0815-backend.zip \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0815-frontend.zip \
  geocoding-addresses-20261130-0815 \
  323d1132a33b09384d7b297563f7055d67b360111639f0fbc988d42ab28b2700 \
  17ca32e03d0c46e72c1aafd1601738a5151f859ce0a57378c434695d10cccb00 \
  index-CHYovOds.js

current=/opt/abr-crm-aster/current
grep -aF 'contacts.address_geocoding' "$current/index.cjs" >/dev/null
grep -aF 'BrasilAPI CEP v2' "$current/index.cjs" >/dev/null
health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/geocoding-addresses-20261130-0815'
printf '%s\nRelease ativa: %s\n' "$health" "$(readlink -f "$current")"
