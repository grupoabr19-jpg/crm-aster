#!/usr/bin/env bash
set -euo pipefail
bash /opt/abr-crm-aster/publish-vm.sh \
  /opt/abr-crm-aster/cnae-automatico-20261129-1810.zip \
  cnae-automatico-20261129-1810 \
  01162a191dcdd4fefbd30cd4eca803d7a54e988c4ef8d93728052561c5c1cc68 \
  index-C7ZknJ9g.js
cd /opt/abr-crm-aster/current
/usr/local/bin/node --check index.cjs
grep -aF '[CNAE enrichment]' index.cjs >/dev/null
grep -aF 'api.opencnpj.com.br' index.cjs >/dev/null
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -F 'index-C7ZknJ9g.js' >/dev/null
printf '\nEnriquecimento automático de CNAE publicado.\n'
