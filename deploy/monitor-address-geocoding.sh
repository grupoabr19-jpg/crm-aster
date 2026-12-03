#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -P pager=off <<'SQL'
SELECT coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS accuracy,count(*)
FROM contacts GROUP BY 1 ORDER BY 2 DESC;
SELECT count(*) FILTER (WHERE raw_data->'geocoding'->>'accuracy'='postal_code') AS postal_code,
       count(*) FILTER (WHERE raw_data->'geocoding'->>'failedAt' IS NOT NULL) AS failed,
       count(*) FILTER (WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
         AND coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') NOT IN ('postal_code','address','rooftop')) AS pending
FROM contacts;
SQL
journalctl -u abr-crm-aster.service --since '15 minutes ago' --no-pager | grep -E 'contacts.address_geocoding|address_geocoding_failed' | tail -n 20 || true
