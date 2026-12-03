ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS priority varchar(16) NOT NULL DEFAULT 'normal';
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS first_response_due_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS resolution_due_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS first_responded_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS assigned_department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS last_status_changed_at timestamptz NOT NULL DEFAULT now();

UPDATE crm_conversations
SET first_response_due_at=coalesce(first_response_due_at,coalesce(waiting_since,last_message_at,now())+interval '30 minutes'),
    resolution_due_at=coalesce(resolution_due_at,coalesce(waiting_since,last_message_at,now())+interval '8 hours')
WHERE status<>'closed';

CREATE TABLE IF NOT EXISTS crm_conversation_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  from_assignee text,
  to_assignee text NOT NULL,
  department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  reason text,
  transferred_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_conversations_sla_idx ON crm_conversations(status,priority,first_response_due_at,resolution_due_at);
CREATE INDEX IF NOT EXISTS crm_conversation_transfers_conversation_idx ON crm_conversation_transfers(conversation_id,created_at DESC);
