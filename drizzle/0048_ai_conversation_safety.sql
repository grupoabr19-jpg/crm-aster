-- Per-conversation authorization is fail-closed. Existing ai_mode='assist' is
-- not treated as proof that an individual conversation was explicitly enabled.
ALTER TABLE crm_conversations
  ADD COLUMN IF NOT EXISTS automation_state varchar(24) NOT NULL DEFAULT 'automation_paused',
  ADD COLUMN IF NOT EXISTS automation_authorized boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS automation_version bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS automation_updated_at timestamptz NOT NULL DEFAULT now();

DO $$ BEGIN
  ALTER TABLE crm_conversations
    ADD CONSTRAINT crm_conversations_automation_state_check
    CHECK (automation_state IN ('ai_active','human_active','waiting_followup','automation_paused','blocked','finished'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS crm_ai_authorization_audit (
  id bigserial PRIMARY KEY,
  conversation_id uuid REFERENCES crm_conversations(id) ON DELETE SET NULL,
  message_id text,
  instance_name text,
  origin varchar(32) NOT NULL,
  automation_state varchar(24),
  responsible text,
  decision varchar(16) NOT NULL CHECK (decision IN ('allowed','blocked','canceled','sent','duplicate','failed')),
  reason text NOT NULL,
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_ai_authorization_audit_created_idx
  ON crm_ai_authorization_audit(created_at DESC);
CREATE INDEX IF NOT EXISTS crm_ai_authorization_audit_conversation_idx
  ON crm_ai_authorization_audit(conversation_id,created_at DESC);

CREATE TABLE IF NOT EXISTS crm_ai_message_runs (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  instance_name text NOT NULL,
  source_message_id text NOT NULL,
  state_version bigint NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','sent','canceled','failed')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(instance_name,source_message_id)
);
CREATE INDEX IF NOT EXISTS crm_ai_message_runs_conversation_idx
  ON crm_ai_message_runs(conversation_id,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_ai_message_runs_status_created_idx
  ON crm_ai_message_runs(status,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_conversations_automation_state_idx
  ON crm_conversations(automation_state);

-- An intent is committed before calling Evolution, allowing its immediate
-- outbound webhook to be attributed to the agent rather than a human takeover.
CREATE TABLE IF NOT EXISTS crm_ai_outbound_intents (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL,
  instance_name text NOT NULL,
  external_key text NOT NULL,
  recipient_phone text NOT NULL,
  source_message_id text NOT NULL,
  body_hash char(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending','observed','sent','failed')),
  external_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(instance_name,source_message_id)
);
CREATE INDEX IF NOT EXISTS crm_ai_outbound_intent_lookup_idx
  ON crm_ai_outbound_intents(instance_name,external_key,recipient_phone,body_hash,created_at DESC)
  WHERE status='sending';

-- Preserve only conversations with a proven prior automated exchange and an
-- active published agent assigned to the owning profile. All others remain paused.
UPDATE crm_conversations c
SET automation_state='ai_active',automation_authorized=true,automation_updated_at=now()
WHERE c.ai_mode='assist' AND c.conversation_type='individual' AND c.status<>'closed'
  AND EXISTS (SELECT 1 FROM crm_ai_decisions d
              WHERE d.conversation_id=c.id AND d.actor='agent:auto')
  AND EXISTS (
    SELECT 1 FROM crm_ai_profile_assignments assignment
    JOIN crm_ai_agents a ON a.id=assignment.agent_id
    WHERE assignment.user_id=c.evolution_owner_user_id AND assignment.enabled=true
      AND a.enabled=true AND a.status='published' AND a.agent_type='triage'
      AND a.activation->>'newMessage'='true'
  )
  AND (EXISTS (SELECT 1 FROM crm_opportunities o WHERE o.conversation_id=c.id)
    OR EXISTS (SELECT 1 FROM contacts ct WHERE regexp_replace(coalesce(ct.phone,''),'\D','','g')=regexp_replace(coalesce(c.phone,''),'\D','','g')
      AND (ct.cnpj IS NOT NULL OR ct.external_code IS NOT NULL)));

INSERT INTO crm_ai_authorization_audit(conversation_id,instance_name,origin,automation_state,
  responsible,decision,reason,outcome)
SELECT c.id,c.evolution_instance_name,'migration',c.automation_state,c.assigned_to,
  'allowed','preserved_proven_prior_automated_conversation','migration_0048'
FROM crm_conversations c
WHERE c.automation_state='ai_active' AND c.automation_authorized=true
  AND EXISTS (SELECT 1 FROM crm_ai_decisions d WHERE d.conversation_id=c.id AND d.actor='agent:auto')
  AND (EXISTS (SELECT 1 FROM crm_opportunities o WHERE o.conversation_id=c.id)
    OR EXISTS (SELECT 1 FROM contacts ct WHERE regexp_replace(coalesce(ct.phone,''),'\D','','g')=regexp_replace(coalesce(c.phone,''),'\D','','g')
      AND (ct.cnpj IS NOT NULL OR ct.external_code IS NOT NULL)))
  AND NOT EXISTS (SELECT 1 FROM crm_ai_authorization_audit a WHERE a.conversation_id=c.id AND a.origin='migration');

INSERT INTO crm_ai_authorization_audit(conversation_id,instance_name,origin,automation_state,
  responsible,decision,reason,outcome)
SELECT c.id,c.evolution_instance_name,'migration',c.automation_state,c.assigned_to,
  'blocked','explicit_conversation_authorization_required','migration_0048'
FROM crm_conversations c
WHERE c.automation_state<>'ai_active'
  AND NOT EXISTS (SELECT 1 FROM crm_ai_authorization_audit a WHERE a.conversation_id=c.id AND a.origin='migration');

UPDATE crm_conversations SET ai_mode='manual'
WHERE automation_state<>'ai_active' AND ai_mode<>'manual';
ALTER TABLE crm_conversations ALTER COLUMN ai_mode SET DEFAULT 'manual';
