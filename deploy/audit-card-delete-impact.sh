#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a

psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
SELECT (SELECT count(*) FROM crm_conversations) AS conversations,
       (SELECT count(*) FROM crm_messages) AS messages,
       (SELECT count(*) FROM crm_opportunities) AS cards,
       (SELECT count(*) FROM contacts) AS contacts;

SELECT (SELECT count(*) FROM crm_quotes q JOIN crm_opportunities o ON o.id=q.opportunity_id) AS quotes_using_cards,
       (SELECT count(*) FROM crm_orders x JOIN crm_opportunities o ON o.id=x.opportunity_id) AS orders_using_cards,
       (SELECT count(*) FROM crm_tasks t JOIN crm_opportunities o ON o.id=t.opportunity_id) AS tasks_using_cards,
       (SELECT count(*) FROM radar_visits v JOIN crm_opportunities o ON o.id=v.opportunity_id) AS visits_using_cards,
       (SELECT count(*) FROM crm_followups f JOIN crm_opportunities o ON o.id=f.opportunity_id) AS followups_using_cards,
       (SELECT count(*) FROM crm_bot_executions b JOIN crm_conversations c ON c.external_key=b.external_key) AS bot_runs_using_conversations;
SQL
