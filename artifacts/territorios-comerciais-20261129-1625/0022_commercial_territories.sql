ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS channel varchar(24) NOT NULL DEFAULT 'retail';
ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS seller_name text;
ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS specialist_name text;
ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS corporate_contact text;
ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS construction_contact text;
ALTER TABLE commercial_regions ADD COLUMN IF NOT EXISTS source_label text;

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS sales_channel varchar(24);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS commercial_region_id uuid REFERENCES commercial_regions(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS commercial_region_cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id uuid NOT NULL REFERENCES commercial_regions(id) ON DELETE CASCADE,
  city_key text NOT NULL,
  city text NOT NULL,
  state varchar(2) NOT NULL,
  latitude numeric(10,7),
  longitude numeric(10,7),
  ddd integer,
  coverage_type varchar(24) NOT NULL DEFAULT 'current',
  source_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (region_id, city_key, state)
);

CREATE INDEX IF NOT EXISTS commercial_region_cities_region_idx ON commercial_region_cities(region_id, coverage_type);
CREATE INDEX IF NOT EXISTS commercial_region_cities_city_idx ON commercial_region_cities(state, city_key);
CREATE INDEX IF NOT EXISTS contacts_commercial_region_idx ON contacts(organization_id, commercial_region_id);
CREATE INDEX IF NOT EXISTS contacts_sales_channel_idx ON contacts(organization_id, sales_channel);
