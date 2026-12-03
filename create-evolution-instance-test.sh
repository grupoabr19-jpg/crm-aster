#!/usr/bin/env bash
set -euo pipefail
KEY=$(sudo cat /opt/evolution/api-key.txt)
curl -sS -X POST http://127.0.0.1:8080/instance/create -H "apikey: $KEY" -H 'Origin: https://grupoabr.agenciaverticale.com.br' -H 'Content-Type: application/json' --data '{"instanceName":"abr-atendimento","integration":"WHATSAPP-BAILEYS","qrcode":true,"groupsIgnore":true}'
