CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS commercial_regions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  source_type varchar(32) NOT NULL,
  source_name text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'processing',
  total_rows integer NOT NULL DEFAULT 0,
  imported_rows integer NOT NULL DEFAULT 0,
  error_rows integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  external_code varchar(80),
  display_name text NOT NULL,
  city text,
  state varchar(2),
  phone varchar(32),
  email varchar(320),
  status varchar(24) NOT NULL DEFAULT 'active',
  owner_name text,
  region_name text,
  credit_limit numeric(14,2),
  last_purchase_band text,
  source_batch_id uuid REFERENCES import_batches(id),
  raw_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contacts_org_external_code ON contacts (organization_id, external_code);
CREATE INDEX IF NOT EXISTS contacts_org_name ON contacts (organization_id, lower(display_name));

CREATE TABLE IF NOT EXISTS production_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  order_number varchar(80) NOT NULL,
  order_date date,
  approval_date date,
  channel text,
  seller_name text,
  region_name text,
  unit_name text,
  customer_name text,
  city text,
  state varchar(2),
  source_batch_id uuid REFERENCES import_batches(id),
  raw_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, order_number)
);

CREATE TABLE IF NOT EXISTS import_errors (
  id bigserial PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES import_batches(id),
  row_number integer NOT NULL,
  message text NOT NULL,
  raw_data jsonb
);
