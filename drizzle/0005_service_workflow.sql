ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS waiting_since timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS assigned_to varchar(160);
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS transferred_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS transfer_reason text;
CREATE INDEX IF NOT EXISTS crm_conversations_waiting_idx ON crm_conversations(status,waiting_since);
