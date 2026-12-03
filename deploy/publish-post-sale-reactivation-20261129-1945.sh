#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/migrate-post-sale-reactivation.sh
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/post-sale-reactivation-20261129-1945.zip \
  post-sale-reactivation-20261129-1945 \
  d3155cb88be0568318e52c17fdb74270a9a4c0babe3408dcb7ce7d75ccd8d225 \
  index-B5iqOaBz.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF 'Atualizar fila de 60 dias' dist/public/assets/index-B5iqOaBz.js >/dev/null
grep -aF 'crm_campaign_dispatches' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-B5iqOaBz.js' >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/trpc/operations.followups)" = 401
printf '\nPós-venda, reativação, campanhas e funil publicados.\n'
