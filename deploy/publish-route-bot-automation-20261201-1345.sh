#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
database_name=$(DATABASE_URL="$DATABASE_URL" /usr/local/bin/node -e "process.stdout.write(new URL(process.env.DATABASE_URL).pathname.slice(1))")
cat /opt/abr-crm-aster/0035_bot_automation.sql | (cd /tmp && sudo -u postgres psql -d "$database_name" -v ON_ERROR_STOP=1)
bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/route-bot-automation-20261201-1345-backend.zip \
  /opt/abr-crm-aster/route-bot-automation-20261201-1345-frontend.zip \
  route-bot-automation-20261201-1345 \
  59847BAE65B15122D300E3FDBB8A566C719083B4C2EA6952D4EB2B274ABBEB10 \
  A03FAF08B56013EBE41865BB8509B10372BF740742EB3991E7CB4841D5E737FE \
  index-CN4UwF9F.js
current=/opt/abr-crm-aster/current
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/route-bot-automation-20261201-1345'
grep -aF '/routes/filter-options' "$current/index.cjs" >/dev/null
grep -aF 'crm_bot_execution_events' "$current/index.cjs" >/dev/null
grep -aF 'Execução com retomada' "$current/dist/public/assets/index-CN4UwF9F.js" >/dev/null
grep -aF 'Prospect CNAE/CNPJ' "$current/dist/public/assets/index-CN4UwF9F.js" >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('public.crm_bot_execution_events'),count(*) FROM contacts WHERE status='prospect';"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
journalctl -u abr-crm-aster.service --since '-3 minutes' --no-pager | tail -n 100
