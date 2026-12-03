ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS unread_count integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS crm_conversations_unread_idx ON crm_conversations(status,unread_count,last_message_at DESC);
