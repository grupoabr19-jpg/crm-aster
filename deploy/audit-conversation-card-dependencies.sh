#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a

psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
SELECT conrelid::regclass AS child_table,
       conname AS constraint_name,
       confrelid::regclass AS parent_table,
       CASE confdeltype
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
       END AS on_delete
FROM pg_constraint
WHERE contype='f'
  AND confrelid IN ('crm_conversations'::regclass,'crm_opportunities'::regclass)
ORDER BY parent_table,child_table,constraint_name;

SELECT 'crm_conversations' AS table_name,count(*) AS records FROM crm_conversations
UNION ALL SELECT 'crm_messages',count(*) FROM crm_messages
UNION ALL SELECT 'crm_opportunities',count(*) FROM crm_opportunities
UNION ALL SELECT 'crm_quotes',count(*) FROM crm_quotes
UNION ALL SELECT 'crm_orders',count(*) FROM crm_orders
UNION ALL SELECT 'crm_tasks',count(*) FROM crm_tasks
UNION ALL SELECT 'radar_visits',count(*) FROM radar_visits
UNION ALL SELECT 'crm_followups',count(*) FROM crm_followups;

SELECT 'crm_opportunities_with_quotes' AS relation,count(DISTINCT opportunity_id) AS parent_records,count(*) AS child_records FROM crm_quotes
UNION ALL SELECT 'crm_opportunities_with_orders',count(DISTINCT opportunity_id),count(*) FROM crm_orders WHERE opportunity_id IS NOT NULL
UNION ALL SELECT 'crm_opportunities_with_visits',count(DISTINCT opportunity_id),count(*) FROM radar_visits WHERE opportunity_id IS NOT NULL
UNION ALL SELECT 'crm_opportunities_with_tasks',count(DISTINCT opportunity_id),count(*) FROM crm_tasks WHERE opportunity_id IS NOT NULL
UNION ALL SELECT 'crm_conversations_with_decisions',count(DISTINCT conversation_id),count(*) FROM crm_ai_decisions WHERE conversation_id IS NOT NULL;

SELECT unit,active,sub
FROM (
  SELECT 'abr-crm-prospect-discovery.timer' AS unit,
         CASE WHEN EXISTS(SELECT 1 FROM pg_stat_activity WHERE false) THEN 'n/a' ELSE 'check-systemd' END AS active,
         'monthly timer' AS sub
) status;
SQL

systemctl is-active abr-crm-prospect-discovery.timer || true
systemctl is-active abr-crm-prospect-discovery.service || true
