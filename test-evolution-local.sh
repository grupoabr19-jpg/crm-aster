#!/usr/bin/env bash
set -euo pipefail
KEY=$(sudo cat /opt/evolution/api-key.txt)
curl -sS -H "Origin: https://grupoabr.agenciaverticale.com.br" -H "apikey: $KEY" http://127.0.0.1:8080/instance/fetchInstances
