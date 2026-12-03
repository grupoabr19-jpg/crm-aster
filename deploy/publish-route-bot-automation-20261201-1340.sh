#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a

database_name=$(DATABASE_URL="$DATABASE_URL" /usr/local/bin/node -e "process.stdout.write(new URL(process.env.DATABASE_URL).pathname.slice(1))")
cat /opt/abr-crm-aster/0035_bot_automation.sql | (cd /tmp && sudo -u postgres psql -d "$database_name" -v ON_ERROR_STOP=1)

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/route-bot-automation-20261201-1340-backend.zip \
  /opt/abr-crm-aster/route-bot-automation-20261201-1340-frontend.zip \
  route-bot-automation-20261201-1340 \
  B7728C451C85150535B6DC1E2EDAE560C79369E2ED5E6CA8A20AE8A73AE5AFAF \
  CDC5D128AA6BF6FD646C1D139F83E0BFD9650AC778B698E74C2B702E99EF4D1A \
  index-CN4UwF9F.js

current=/opt/abr-crm-aster/current
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/route-bot-automation-20261201-1340'
grep -aF '/routes/filter-options' "$current/index.cjs" >/dev/null
grep -aF 'crm_bot_execution_events' "$current/index.cjs" >/dev/null
grep -aF 'Execução com retomada' "$current/dist/public/assets/index-CN4UwF9F.js" >/dev/null
grep -aF 'Prospect CNAE/CNPJ' "$current/dist/public/assets/index-CN4UwF9F.js" >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('public.crm_bot_execution_events'),count(*) FROM contacts WHERE status='prospect';"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
journalctl -u abr-crm-aster.service --since '-3 minutes' --no-pager | tail -n 100
