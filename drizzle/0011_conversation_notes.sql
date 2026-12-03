CREATE TABLE IF NOT EXISTS crm_conversation_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  author_name varchar(160), body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_conversation_notes_idx ON crm_conversation_notes(conversation_id,created_at DESC);
