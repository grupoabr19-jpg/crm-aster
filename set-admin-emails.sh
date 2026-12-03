#!/usr/bin/env bash
set -euo pipefail
ENV_FILE=/opt/abr-crm-aster/.env
if grep -q '^ADMIN_EMAILS=' "$ENV_FILE"; then
  sed -i 's#^ADMIN_EMAILS=.*#ADMIN_EMAILS=thiago.almeida@grupoabr.com.br,pietra.leite@grupoabr.com.br#' "$ENV_FILE"
else
  printf '\nADMIN_EMAILS=thiago.almeida@grupoabr.com.br,pietra.leite@grupoabr.com.br\n' >> "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
