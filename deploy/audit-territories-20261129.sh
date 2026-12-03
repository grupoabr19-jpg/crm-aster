#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "
SELECT r.channel,r.name,r.seller_name,
       count(DISTINCT rc.id) FILTER (WHERE rc.coverage_type='current') AS current_cities,
       count(DISTINCT rc.id) FILTER (WHERE rc.coverage_type='potential') AS potential_cities,
       count(DISTINCT c.id) AS contacts
FROM commercial_regions r
LEFT JOIN commercial_region_cities rc ON rc.region_id=r.id
LEFT JOIN contacts c ON c.commercial_region_id=r.id
WHERE r.active
GROUP BY r.id ORDER BY CASE r.channel WHEN 'retail' THEN 0 ELSE 1 END,r.name;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -c "
SELECT
  count(*) AS total,
  count(*) FILTER (WHERE nullif(trim(city),'') IS NULL OR nullif(trim(state),'') IS NULL) AS missing_city_or_state,
  count(*) FILTER (WHERE nullif(trim(city),'') IS NOT NULL AND nullif(trim(state),'') IS NOT NULL) AS outside_covered_ddds
FROM contacts c JOIN commercial_regions r ON r.id=c.commercial_region_id
WHERE r.channel='wholesale' AND r.seller_name IS NULL;"
systemctl is-active abr-crm-aster.service
readlink -f /opt/abr-crm-aster/current
