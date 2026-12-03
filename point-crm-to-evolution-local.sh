#!/usr/bin/env bash
set -euo pipefail
ENV_FILE=/opt/abr-crm-aster/.env
sudo sed -i 's#^EVOLUTION_API_URL=.*#EVOLUTION_API_URL=http://127.0.0.1:8080#' "$ENV_FILE"
sudo systemctl restart abr-crm-aster
