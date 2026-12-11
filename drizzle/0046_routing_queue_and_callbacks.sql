ALTER TABLE crm_conversation_transfers
  ALTER COLUMN to_assignee DROP NOT NULL;

ALTER TABLE crm_conversation_transfers
  ADD COLUMN IF NOT EXISTS transfer_kind varchar(32) NOT NULL DEFAULT 'seller_assignment';

ALTER TABLE crm_tasks
  ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES crm_conversations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS created_by integer REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

CREATE INDEX IF NOT EXISTS crm_tasks_conversation_due_idx
  ON crm_tasks(conversation_id, due_at) WHERE status='pending';

CREATE INDEX IF NOT EXISTS crm_tasks_due_pending_idx
  ON crm_tasks(due_at, assigned_to) WHERE status='pending';
