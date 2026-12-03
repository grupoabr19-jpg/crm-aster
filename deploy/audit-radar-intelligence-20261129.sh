#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
SELECT status,coalesce(sales_channel,'(null)') AS channel,count(*) FROM contacts GROUP BY status,sales_channel ORDER BY status,channel;
SELECT coalesce(raw_data->'geocoding'->>'accuracy','municipality_center') AS accuracy,count(*) FROM contacts WHERE status<>'prospect' GROUP BY 1 ORDER BY 1;
SELECT count(*) FILTER(WHERE primary_cnae IS NOT NULL) AS with_cnae,
       count(*) FILTER(WHERE primary_cnae IS NULL AND length(regexp_replace(coalesce(cnpj,''),'[^0-9]','','g'))=14) AS cnae_pending,
       count(*) FILTER(WHERE status='prospect') AS prospects
FROM contacts;
SELECT count(*) AS curation_rows FROM radar_cnae_curations;
SELECT count(*) AS segment_mappings FROM radar_cnae_segment_mappings;
SQL
sudo -n journalctl -u abr-crm-aster.service -n 30 --no-pager | tail -n 30
