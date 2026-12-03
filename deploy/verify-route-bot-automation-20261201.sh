#!/usr/bin/env bash
set -u
set -a
source /opt/abr-crm-aster/.env
set +a
current=/opt/abr-crm-aster/current
printf 'release=%s\n' "$(readlink -f "$current")"
systemctl show abr-crm-aster.service -p ActiveState -p SubState -p NRestarts -p MainPID
printf 'health='; curl -sS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health; printf '\n'
printf 'root_status='; curl -sS --max-time 20 -o /tmp/crm-root.html -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/; printf '\n'
printf 'asset='; grep -o 'index-[A-Za-z0-9_-]*\.js' /tmp/crm-root.html | head -n1
printf 'route_options_unauth='; curl -sS --max-time 20 -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/api/routes/filter-options; printf '\n'
printf 'bot_table='; psql "$DATABASE_URL" -Atqc "SELECT to_regclass('public.crm_bot_execution_events');"
printf 'trigger_column='; psql "$DATABASE_URL" -Atqc "SELECT count(*) FROM information_schema.columns WHERE table_name='crm_bot_flows' AND column_name='trigger_config';"
printf 'prospects='; psql "$DATABASE_URL" -Atqc "SELECT count(*) FROM contacts WHERE status='prospect';"
printf 'backend_route_marker='; grep -aFc '/routes/filter-options' "$current/index.cjs"
printf 'backend_bot_marker='; grep -aFc 'crm_bot_execution_events' "$current/index.cjs"
printf 'frontend_route_marker='; grep -aFc 'Prospect CNAE/CNPJ' "$current/dist/public/assets/index-CN4UwF9F.js"
printf 'frontend_bot_marker='; grep -aFc 'retomada de perguntas' "$current/dist/public/assets/index-CN4UwF9F.js"
journalctl -u abr-crm-aster.service --since '-10 minutes' --no-pager | tail -n 120
