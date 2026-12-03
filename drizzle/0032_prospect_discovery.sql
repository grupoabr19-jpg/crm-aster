CREATE TABLE IF NOT EXISTS radar_prospect_discovery_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source_name text NOT NULL,
  snapshot_date date NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'running',
  known_customers integer NOT NULL DEFAULT 0,
  target_cnaes integer NOT NULL DEFAULT 0,
  regional_companies integer NOT NULL DEFAULT 0,
  prospects_created integer NOT NULL DEFAULT 0,
  prospects_updated integer NOT NULL DEFAULT 0,
  opportunities_created integer NOT NULL DEFAULT 0,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS radar_prospect_discovery_runs_date_idx ON radar_prospect_discovery_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS contacts_prospect_source_idx ON contacts(organization_id,status,source_kind,updated_at DESC);
