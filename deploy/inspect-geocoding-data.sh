#!/usr/bin/env bash
set -euo pipefail
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -P pager=off <<'SQL'
SELECT count(*) AS total,
       count(*) FILTER (WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8) AS valid_cep,
       count(DISTINCT regexp_replace(postal_code,'[^0-9]','','g')) FILTER (WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8) AS unique_cep,
       count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL) AS with_address,
       count(*) FILTER (WHERE nullif(trim(address),'') IS NOT NULL AND length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8) AS address_and_cep
FROM contacts;
SELECT status,count(*) AS total,
       count(*) FILTER (WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8) AS valid_cep
FROM contacts GROUP BY status ORDER BY status;
SELECT postal_code,address,city,state,count(*) AS customers
FROM contacts
WHERE length(regexp_replace(coalesce(postal_code,''),'[^0-9]','','g'))=8
GROUP BY postal_code,address,city,state ORDER BY customers DESC LIMIT 10;
SQL
