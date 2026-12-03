#!/usr/bin/env bash
set -euo pipefail
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-evolution-domain
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
grupoabr.agenciaverticale.com.br {
    encode gzip
    reverse_proxy 127.0.0.1:3000
}

agentedeia.agenciaverticale.com.br {
    encode gzip
    reverse_proxy 127.0.0.1:8080
}
EOF
KEY=$(sudo cat /opt/evolution/api-key.txt)
ENV_FILE=/opt/abr-crm-aster/.env
if grep -q '^EVOLUTION_API_KEY=' "$ENV_FILE"; then
  sudo sed -i "s#^EVOLUTION_API_KEY=.*#EVOLUTION_API_KEY=$KEY#" "$ENV_FILE"
else
  printf '\nEVOLUTION_API_KEY=%s\n' "$KEY" | sudo tee -a "$ENV_FILE" >/dev/null
fi
sudo chmod 600 "$ENV_FILE"
sudo systemctl reload caddy
sudo systemctl restart abr-crm-aster
