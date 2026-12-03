#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "SELECT count(*) AS pending_followups FROM crm_followups WHERE status='pending'; SELECT count(*) AS contacts_with_duplicate_pending FROM (SELECT contact_id FROM crm_followups WHERE status='pending' GROUP BY contact_id HAVING count(*) > 1) d;"
