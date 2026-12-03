CREATE TABLE IF NOT EXISTS crm_audit_log (
  id bigserial PRIMARY KEY,
  actor text,
  action varchar(240) NOT NULL,
  entity_type varchar(80),
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_audit_log_date_idx ON crm_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS crm_audit_log_actor_idx ON crm_audit_log(actor,created_at DESC);
