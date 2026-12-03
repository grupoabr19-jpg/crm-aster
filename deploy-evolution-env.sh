#!/usr/bin/env bash
set -euo pipefail
source /opt/evolution/credentials.env
API_KEY="$(/usr/local/bin/node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
printf '%s\n' "$API_KEY" | sudo tee /opt/evolution/api-key.txt >/dev/null
sudo chown opc:opc /opt/evolution/api-key.txt
sudo chmod 600 /opt/evolution/api-key.txt
sudo tee /opt/evolution-api/.env >/dev/null <<EOF
SERVER_NAME=evolution
SERVER_TYPE=http
SERVER_PORT=8080
SERVER_URL=https://agentedeia.agenciaverticale.com.br
TZ=America/Sao_Paulo
DOCKER_ENV=true
DATABASE_PROVIDER=postgresql
DATABASE_CONNECTION_URI=postgresql://${DATABASE_USER}:${DATABASE_PASSWORD}@127.0.0.1:5432/${DATABASE_NAME}?schema=evolution_api
DATABASE_CONNECTION_CLIENT_NAME=evolution
DATABASE_SAVE_DATA_INSTANCE=true
DATABASE_SAVE_DATA_NEW_MESSAGE=true
DATABASE_SAVE_MESSAGE_UPDATE=true
DATABASE_SAVE_DATA_CONTACTS=true
DATABASE_SAVE_DATA_CHATS=true
DATABASE_SAVE_DATA_LABELS=true
DATABASE_SAVE_DATA_HISTORIC=true
DATABASE_SAVE_IS_ON_WHATSAPP=true
DATABASE_DELETE_MESSAGE=true
CACHE_REDIS_ENABLED=true
CACHE_REDIS_URI=redis://:${REDIS_PASSWORD}@127.0.0.1:6379
CACHE_REDIS_PREFIX_KEY=evolution
CACHE_REDIS_TTL=604800
CACHE_REDIS_SAVE_INSTANCES=true
CACHE_LOCAL_ENABLED=false
CORS_ORIGIN=https://grupoabr.agenciaverticale.com.br
CORS_METHODS=GET,POST,PUT,DELETE
CORS_CREDENTIALS=true
AUTHENTICATION_API_KEY=${API_KEY}
AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES=false
EOF
sudo chown opc:opc /opt/evolution-api/.env
sudo chmod 600 /opt/evolution-api/.env
