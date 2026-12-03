CREATE TABLE IF NOT EXISTS crm_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_key varchar(160) NOT NULL UNIQUE,
  phone varchar(40) NOT NULL, display_name text NOT NULL DEFAULT '', status varchar(16) NOT NULL DEFAULT 'open',
  last_message_text text NOT NULL DEFAULT '', last_message_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_id varchar(200) NOT NULL UNIQUE, external_key varchar(160) NOT NULL,
  direction varchar(16) NOT NULL, body text NOT NULL DEFAULT '', raw_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_conversations_status_date ON crm_conversations(status,last_message_at DESC);
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS profile_picture_url text;
