#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/relatorios-20261129-2045.zip \
  relatorios-20261129-2045 \
  86aefc4f5ad39dd7c94422bbde8cd21af5835cfc416ecb1076e8f225f8a0bf53 \
  index-DXH19dpO.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'Faturamento por produto' dist/public/assets/index-DXH19dpO.js >/dev/null
grep -aF 'detailedReports' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-DXH19dpO.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' 'https://grupoabr.agenciaverticale.com.br/api/trpc/operations.detailedReports?input=%7B%22json%22%3A%7B%22days%22%3A%2230%22%7D%7D')" = 401
printf '\nRelatórios completos publicados e protegidos.\n'
