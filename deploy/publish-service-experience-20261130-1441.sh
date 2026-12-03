#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a

database_name=$(DATABASE_URL="$DATABASE_URL" /usr/local/bin/node -e "process.stdout.write(new URL(process.env.DATABASE_URL).pathname.slice(1))")
cat /opt/abr-crm-aster/0034_ai_studio.sql | (cd /tmp && sudo -u postgres psql -d "$database_name" -v ON_ERROR_STOP=1)

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/service-experience-20261130-1441-backend.zip \
  /opt/abr-crm-aster/service-experience-20261130-1441-frontend.zip \
  service-experience-20261130-1441 \
  B3A954CE08759851FAB839F457F60B7B00D57B2F072F19D9BBFB946A35B44B7C \
  EF3FE7D5BF31E8081783A8AB73805861F9DF52905AEF70AE38ACF2D831F2951F \
  index-DCVdpfAh.js

current=/opt/abr-crm-aster/current
bundle="$current/dist/public/assets/index-DCVdpfAh.js"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/service-experience-20261130-1441'
grep -aF 'Etapas da conversa' "$bundle" >/dev/null
grep -aF 'Blocos do fluxo' "$bundle" >/dev/null
grep -aF 'Credenciais de IA' "$bundle" >/dev/null

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('public.crm_ai_knowledge_bases'),to_regclass('public.crm_bot_flows'),to_regclass('public.crm_bot_executions');"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
journalctl -u abr-crm-aster.service --since '-3 minutes' --no-pager | tail -n 100
