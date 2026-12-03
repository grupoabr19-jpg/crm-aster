#!/usr/bin/env bash
set -u
release=$(readlink -f /opt/abr-crm-aster/current)
asset=index-Db6wLzaG.js
printf 'release=%s\nservice=%s\n' "$release" "$(systemctl is-active abr-crm-aster.service)"
printf 'health='; curl -sS -o /tmp/ai-health -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/health; printf ' '; cat /tmp/ai-health; printf '\n'
printf 'home='; curl -sS -o /tmp/ai-home -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/; printf ' asset='; grep -Foc "$asset" /tmp/ai-home
printf 'provider_status='; curl -sS -o /tmp/ai-provider -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/trpc/ai.providerStatus; printf ' body='; head -c 160 /tmp/ai-provider; printf '\n'
printf 'frontend_marker='; grep -aFoc 'fallback autom' "/opt/abr-crm-aster/current/dist/public/assets/$asset"
printf 'backend_marker='; grep -aFoc 'crm_ai_decisions' /opt/abr-crm-aster/current/index.cjs
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -tAc "SELECT count(*) FROM crm_ai_decisions; SELECT ai_mode,count(*) FROM crm_conversations GROUP BY ai_mode ORDER BY ai_mode;"
