#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a

database_name=$(DATABASE_URL="$DATABASE_URL" /usr/local/bin/node -e "process.stdout.write(new URL(process.env.DATABASE_URL).pathname.slice(1))")
cat /opt/abr-crm-aster/0033_service_administration.sql | (cd /tmp && sudo -u postgres psql -d "$database_name" -v ON_ERROR_STOP=1)

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/service-platform-20261130-1425-backend.zip \
  /opt/abr-crm-aster/service-platform-20261130-1425-frontend.zip \
  service-platform-20261130-1425 \
  129E4E9E59EFF87D557753163BE2FE160DFC65136363B7B16E5A0AACE9CE013D \
  85435F13F6850F82CA5FDC1B1262BB07F2DD17C06FBBC7117FE7C11F5D36FC46 \
  index-CJZhXLXt.js

current=/opt/abr-crm-aster/current
bundle="$current/dist/public/assets/index-CJZhXLXt.js"
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/service-platform-20261130-1425'
grep -aF 'Credenciais de IA' "$bundle" >/dev/null
grep -aF 'Minha fila' "$bundle" >/dev/null
grep -aF 'Canais de atendimento' "$bundle" >/dev/null

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('public.crm_service_channels'),to_regclass('public.crm_ai_provider_credentials'),count(*) FROM crm_departments;"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
journalctl -u abr-crm-aster.service --since '-3 minutes' --no-pager | tail -n 80
