#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/radar-map-render-20261130-1229-backend.zip \
  /opt/abr-crm-aster/radar-map-render-20261130-1229-frontend.zip \
  radar-map-render-20261130-1229 \
  2fe8e737039a983b22d0defacfbc1ae9bb96a4c06123f52e30e07654dad24732 \
  b790a541ccd1a29d5f80969118e50c1b28419e3ef9cfd09aacf16adac3b32088 \
  index-CYobACI1.js
current=/opt/abr-crm-aster/current
bundle="$current/dist/public/assets/index-CYobACI1.js"
grep -aF 'Cliente ativo' "$bundle" >/dev/null
grep -aF 'Cliente inativo' "$bundle" >/dev/null
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/radar-map-render-20261130-1229'
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
