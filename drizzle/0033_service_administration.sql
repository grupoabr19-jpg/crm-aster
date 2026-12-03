ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone varchar(32);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS signature text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE crm_departments ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE crm_departments ADD COLUMN IF NOT EXISTS color varchar(16) NOT NULL DEFAULT '#5278e9';
ALTER TABLE crm_departments ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE crm_departments ADD COLUMN IF NOT EXISTS routing_strategy varchar(24) NOT NULL DEFAULT 'manual';
ALTER TABLE crm_departments ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS crm_business_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  timezone varchar(80) NOT NULL DEFAULT 'America/Sao_Paulo',
  schedule jsonb NOT NULL DEFAULT '{}'::jsonb,
  holidays jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS crm_service_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  channel_type varchar(24) NOT NULL DEFAULT 'whatsapp',
  provider varchar(40) NOT NULL DEFAULT 'evolution',
  external_key text,
  phone varchar(32),
  status varchar(24) NOT NULL DEFAULT 'offline',
  department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  business_hours_id uuid REFERENCES crm_business_hours(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS crm_service_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  color varchar(16) NOT NULL DEFAULT '#5278e9',
  description text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS crm_service_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  description text,
  color varchar(16) NOT NULL DEFAULT '#253575',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS crm_service_group_members (
  group_id uuid NOT NULL REFERENCES crm_service_groups(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS crm_conversation_tags (
  conversation_id uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES crm_service_tags(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, tag_id)
);

CREATE TABLE IF NOT EXISTS crm_ai_provider_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider varchar(40) NOT NULL,
  label varchar(120) NOT NULL,
  base_url text,
  default_model text,
  secret_ciphertext text NOT NULL,
  secret_iv varchar(64) NOT NULL,
  secret_tag varchar(64) NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_test_status varchar(24),
  last_test_message text,
  last_tested_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, provider, label)
);

ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS service_channel_id uuid REFERENCES crm_service_channels(id) ON DELETE SET NULL;

INSERT INTO crm_departments(name, description, color)
VALUES ('Geral', 'Fila geral de atendimento', '#5278e9')
ON CONFLICT(name) DO NOTHING;

INSERT INTO crm_department_members(department_id, user_id)
SELECT d.id, u.id FROM crm_departments d CROSS JOIN users u
WHERE d.name = 'Geral'
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS crm_service_channels_org_idx ON crm_service_channels(organization_id, active, status);
CREATE INDEX IF NOT EXISTS crm_service_tags_org_idx ON crm_service_tags(organization_id, active, name);
CREATE INDEX IF NOT EXISTS crm_service_groups_org_idx ON crm_service_groups(organization_id, active, name);
