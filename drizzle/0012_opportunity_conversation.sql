ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES crm_conversations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS crm_opportunities_conversation_idx ON crm_opportunities(conversation_id);
