#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/radar-map-markers-20261130-0812-backend.zip \
  /opt/abr-crm-aster/radar-map-markers-20261130-0812-frontend.zip \
  radar-map-markers-20261130-0812 \
  dbcd54691d5799159a5ddd2e9e83b5abeb6590e7abdf8c12d0baa60ba9c11fb6 \
  988ecb3e3ed4fb25ba5545cb87a734755f7a1a79337384d5ef509075fc6aa8a5 \
  index-xhp9FV6I.js

current=/opt/abr-crm-aster/current
bundle="$current/dist/public/assets/index-xhp9FV6I.js"
grep -aF 'Cliente ativo' "$bundle" >/dev/null
grep -aF 'Cliente inativo' "$bundle" >/dev/null
grep -aF 'Cidade no entorno' "$bundle" >/dev/null
! grep -aF 'Ativo comprovado' "$bundle" >/dev/null
health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/radar-map-markers-20261130-0812'
printf '%s\nRelease ativa: %s\n' "$health" "$(readlink -f "$current")"
