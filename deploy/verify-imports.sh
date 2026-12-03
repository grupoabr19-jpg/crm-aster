set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/importacao-lotes-20261129-1322"
systemctl is-active --quiet abr-crm-aster.service
curl -fsS https://grupoabr.agenciaverticale.com.br/api/health | grep -Fq '"status":"ok"'
curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -Fq 'index-DTWJJKgS.js'
test "$(curl -sS -o /dev/null -w '%{http_code}' https://grupoabr.agenciaverticale.com.br/assets/spreadsheet.worker-uF1Y-xZ4.js)" = 200
test "$(curl -sS -o /dev/null -w '%{http_code}' 'https://grupoabr.agenciaverticale.com.br/api/trpc/crm.spreadsheetImportHistory')" = 403
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT to_regclass('public.spreadsheet_runs') IS NOT NULL AND to_regclass('public.production_import_lines') IS NOT NULL AND to_regclass('public.imported_form_responses') IS NOT NULL"
printf 'Produção verificada: release, serviço, frontend, worker, autenticação e esquema.\n'
