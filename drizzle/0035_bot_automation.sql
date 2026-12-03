ALTER TABLE crm_bot_flows ADD COLUMN IF NOT EXISTS trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS crm_bot_execution_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id uuid NOT NULL REFERENCES crm_bot_executions(id) ON DELETE CASCADE,
  node_id text,
  event_type varchar(40) NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_bot_execution_events_execution_idx
  ON crm_bot_execution_events(execution_id,created_at);

CREATE INDEX IF NOT EXISTS crm_bot_executions_waiting_idx
  ON crm_bot_executions(external_key,status,started_at DESC);
