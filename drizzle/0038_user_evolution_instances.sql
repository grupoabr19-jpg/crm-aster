CREATE TABLE IF NOT EXISTS crm_evolution_user_instances (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  instance_name varchar(40) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm_conversations
  ADD COLUMN IF NOT EXISTS evolution_instance_name varchar(40) NOT NULL DEFAULT 'abr-atendimento';
ALTER TABLE crm_conversations
  ADD COLUMN IF NOT EXISTS evolution_owner_user_id integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE crm_messages
  ADD COLUMN IF NOT EXISTS evolution_instance_name varchar(40) NOT NULL DEFAULT 'abr-atendimento';

UPDATE crm_messages m
SET evolution_instance_name=c.evolution_instance_name
FROM crm_conversations c
WHERE c.external_key=m.external_key
  AND m.evolution_instance_name='abr-atendimento';

ALTER TABLE crm_conversations
  DROP CONSTRAINT IF EXISTS crm_conversations_external_key_key;
ALTER TABLE crm_messages
  DROP CONSTRAINT IF EXISTS crm_messages_external_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS crm_conversations_instance_external_key_uq
  ON crm_conversations(evolution_instance_name,external_key);
CREATE INDEX IF NOT EXISTS crm_conversations_instance_owner_idx
  ON crm_conversations(evolution_owner_user_id,status,last_message_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS crm_messages_instance_external_id_uq
  ON crm_messages(evolution_instance_name,external_id);
CREATE INDEX IF NOT EXISTS crm_messages_instance_external_key_idx
  ON crm_messages(evolution_instance_name,external_key,created_at);
