ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS ai_mode varchar(16) NOT NULL DEFAULT 'assist';
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS ai_last_decision_at timestamptz;

CREATE TABLE IF NOT EXISTS crm_ai_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES crm_conversations(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  opportunity_id uuid REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  agent_type varchar(24) NOT NULL,
  intent text NOT NULL,
  lead_stage varchar(24) NOT NULL,
  confidence numeric(5,4) NOT NULL,
  collected jsonb NOT NULL DEFAULT '{}'::jsonb,
  input_message text NOT NULL,
  context_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_text text NOT NULL,
  reason text,
  escalated boolean NOT NULL DEFAULT false,
  provider varchar(40),
  model varchar(120),
  actor text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_ai_decisions_conversation_idx ON crm_ai_decisions(conversation_id,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_ai_decisions_contact_idx ON crm_ai_decisions(contact_id,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_ai_decisions_intent_idx ON crm_ai_decisions(intent,lead_stage,created_at DESC);
