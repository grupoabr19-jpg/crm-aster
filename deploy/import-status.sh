set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -F '|' -Atc "
SELECT 'contacts',count(*) FROM contacts
UNION ALL SELECT 'contacts_with_code',count(*) FROM contacts WHERE nullif(trim(external_code),'') IS NOT NULL
UNION ALL SELECT 'contacts_with_cnpj',count(*) FROM contacts WHERE nullif(trim(cnpj),'') IS NOT NULL
UNION ALL SELECT 'production_orders',count(*) FROM production_orders
UNION ALL SELECT 'production_lines',count(*) FROM production_import_lines
UNION ALL SELECT 'spreadsheet_runs',count(*) FROM spreadsheet_runs
UNION ALL SELECT 'routes',count(*) FROM radar_routes
ORDER BY 1"
