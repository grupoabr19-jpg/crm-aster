CREATE TABLE IF NOT EXISTS radar_cnae_curations (
  cnae varchar(7) PRIMARY KEY,
  description text,
  review_status varchar(24) NOT NULL DEFAULT 'pending',
  source_customer_count integer NOT NULL DEFAULT 0,
  customer_share numeric(10,6) NOT NULL DEFAULT 0,
  fit_score integer NOT NULL DEFAULT 0,
  rationale jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS radar_macro_segments (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS radar_micro_segments (
  id serial PRIMARY KEY,
  macro_segment_id integer NOT NULL REFERENCES radar_macro_segments(id) ON DELETE CASCADE,
  name text NOT NULL,
  UNIQUE(macro_segment_id,name)
);
CREATE TABLE IF NOT EXISTS radar_cnae_segment_mappings (
  cnae varchar(7) PRIMARY KEY,
  micro_segment_id integer NOT NULL REFERENCES radar_micro_segments(id),
  source_name text NOT NULL DEFAULT 'crm_aster',
  review_status varchar(24) NOT NULL DEFAULT 'approved',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_cnae_curations_status_idx ON radar_cnae_curations(review_status,fit_score DESC);
