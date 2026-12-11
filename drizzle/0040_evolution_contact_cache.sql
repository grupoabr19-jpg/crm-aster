CREATE TABLE IF NOT EXISTS crm_evolution_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evolution_instance_name text NOT NULL,
  external_id text NOT NULL,
  phone text NOT NULL,
  display_name text,
  is_business boolean NOT NULL DEFAULT false,
  raw_data jsonb,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (evolution_instance_name, external_id)
);
CREATE INDEX IF NOT EXISTS crm_evolution_contacts_instance_idx ON crm_evolution_contacts(evolution_instance_name, last_seen_at DESC);
