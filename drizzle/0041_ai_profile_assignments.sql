CREATE TABLE IF NOT EXISTS crm_ai_profile_assignments (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES crm_ai_agents(id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
