ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS conversation_type varchar(16) NOT NULL DEFAULT 'individual';
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS group_jid varchar(120);
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS last_participant_phone varchar(32);
CREATE INDEX IF NOT EXISTS crm_conversations_group_idx ON crm_conversations(group_jid);
