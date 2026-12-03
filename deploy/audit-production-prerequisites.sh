#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
printf 'session_secret_length=%s\n' "${#SESSION_SECRET}"
printf 'database_url=%s\n' "$([[ -n ${DATABASE_URL:-} ]] && echo configured || echo missing)"
printf 'evolution_url=%s\n' "$([[ -n ${EVOLUTION_API_URL:-} ]] && echo configured || echo missing)"
printf 'systemd='; systemctl --version | head -n1
printf 'postgres='; pg_dump --version
df -h /opt/abr-crm-aster
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
printf '\n'
