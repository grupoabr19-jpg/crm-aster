#!/usr/bin/env bash
set -euo pipefail
umask 077
set -a
source /opt/abr-crm-aster/.env
set +a
backup=/opt/abr-crm-aster/backups/before-conversation-sla-20261129.dump
mkdir -p /opt/abr-crm-aster/backups
if [[ ! -e "$backup" ]]; then pg_dump "$DATABASE_URL" --format=custom --file="$backup"; fi
test -s "$backup"
pg_restore --list "$backup" >/dev/null
db_name=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)))')
app_role=$(/usr/local/bin/node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
{
  cat /opt/abr-crm-aster/0024_conversation_sla_and_routing.sql
  printf '\nGRANT SELECT,INSERT,UPDATE,DELETE ON crm_conversation_transfers TO :"app_role";\n'
} | sudo -n -u postgres psql -X --dbname="$db_name" -v ON_ERROR_STOP=1 -v app_role="$app_role" --single-transaction
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='crm_conversations' AND column_name IN ('priority','first_response_due_at','resolution_due_at','first_responded_at','assigned_department_id','closed_at')" | grep -Fx 6
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
WITH conversation AS (
  INSERT INTO crm_conversations(external_key,phone,display_name,status,priority,first_response_due_at,resolution_due_at)
  VALUES('validation-sla-rollback','00000000000','VALIDATION SLA','open','urgent',now()+interval '5 minutes',now()+interval '2 hours') RETURNING id
)
INSERT INTO crm_conversation_transfers(conversation_id,to_assignee,reason,transferred_by)
SELECT id,'validation@example.com','schema validation','validation@example.com' FROM conversation;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM crm_conversations WHERE external_key='validation-sla-rollback' AND priority='urgent') THEN RAISE EXCEPTION 'SLA validation failed'; END IF; END $$;
ROLLBACK;
SQL
printf 'Migração e permissões de SLA validadas.\n'
