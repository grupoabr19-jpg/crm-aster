ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS identity jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS behavior jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS skills jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS conversation_flow jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS activation jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE crm_ai_agents ADD COLUMN IF NOT EXISTS status varchar(24) NOT NULL DEFAULT 'draft';

UPDATE crm_ai_agents SET organization_id=(SELECT id FROM organizations ORDER BY created_at LIMIT 1) WHERE organization_id IS NULL;

CREATE TABLE IF NOT EXISTS crm_ai_knowledge_bases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(160) NOT NULL,
  description text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organization_id,name)
);

CREATE TABLE IF NOT EXISTS crm_ai_knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  knowledge_base_id uuid NOT NULL REFERENCES crm_ai_knowledge_bases(id) ON DELETE CASCADE,
  source_type varchar(24) NOT NULL,
  title varchar(200) NOT NULL,
  source_url text,
  content text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(24) NOT NULL DEFAULT 'ready',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_ai_agent_knowledge (
  agent_id uuid NOT NULL REFERENCES crm_ai_agents(id) ON DELETE CASCADE,
  knowledge_base_id uuid NOT NULL REFERENCES crm_ai_knowledge_bases(id) ON DELETE CASCADE,
  PRIMARY KEY(agent_id,knowledge_base_id)
);

CREATE TABLE IF NOT EXISTS crm_bot_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name varchar(160) NOT NULL,
  description text,
  trigger_type varchar(40) NOT NULL DEFAULT 'new_conversation',
  channel_id uuid REFERENCES crm_service_channels(id) ON DELETE SET NULL,
  nodes jsonb NOT NULL DEFAULT '[]'::jsonb,
  edges jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(24) NOT NULL DEFAULT 'draft',
  version integer NOT NULL DEFAULT 1,
  published_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organization_id,name)
);

CREATE TABLE IF NOT EXISTS crm_bot_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id uuid NOT NULL REFERENCES crm_bot_flows(id) ON DELETE CASCADE,
  external_key text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'started',
  current_node_id text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE(flow_id,external_key)
);

CREATE INDEX IF NOT EXISTS crm_ai_knowledge_sources_base_idx ON crm_ai_knowledge_sources(knowledge_base_id,status);
CREATE INDEX IF NOT EXISTS crm_bot_flows_org_idx ON crm_bot_flows(organization_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS crm_bot_executions_key_idx ON crm_bot_executions(external_key,status,started_at DESC);
