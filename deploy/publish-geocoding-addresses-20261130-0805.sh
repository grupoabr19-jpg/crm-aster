#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0805-backend.zip \
  /opt/abr-crm-aster/geocoding-addresses-20261130-0805-frontend.zip \
  geocoding-addresses-20261130-0805 \
  a93c8fdf25f137bd6518a5e3ae373db0e37e9828f6c620059bf356ae2dfb5954 \
  03ae81775637e516cfaceb15a2721c60f56d07c57978cd96e3e87f88530a71fb \
  index-CHYovOds.js

current=/opt/abr-crm-aster/current
grep -aF 'contacts.address_geocoding' "$current/index.cjs" >/dev/null
grep -aF 'BrasilAPI CEP v2' "$current/index.cjs" >/dev/null
health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/geocoding-addresses-20261130-0805'
printf '%s\nRelease ativa: %s\n' "$health" "$(readlink -f "$current")"
