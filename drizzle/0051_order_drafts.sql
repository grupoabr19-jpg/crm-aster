CREATE TABLE IF NOT EXISTS crm_order_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  created_by integer NOT NULL REFERENCES users(id),
  updated_by integer NOT NULL REFERENCES users(id),
  crm_reference uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  status varchar(32) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','waiting_integration','sending','reconciliation','accepted','rejected','invoiced','cancelled')),
  integration_status varchar(32) NOT NULL DEFAULT 'unavailable'
    CHECK (integration_status IN ('unavailable','draft','sending','reconciliation','accepted','rejected','invoiced','cancelled')),
  external_order_id text,
  external_order_number text,
  raw_external_status text,
  integration_error text,
  unit_name text,
  delivery_mode varchar(24) NOT NULL DEFAULT 'delivery'
    CHECK (delivery_mode IN ('delivery','pickup')),
  contact_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  address_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  payment_terms text,
  discount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  freight numeric(14,2) NOT NULL DEFAULT 0 CHECK (freight >= 0),
  notes text,
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  total numeric(14,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  submitted_at timestamptz,
  last_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_order_drafts_opportunity_idx
  ON crm_order_drafts (opportunity_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS crm_order_drafts_contact_idx
  ON crm_order_drafts (contact_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS crm_order_drafts_status_idx
  ON crm_order_drafts (organization_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS crm_order_draft_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES crm_order_drafts(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  product_code text,
  description text NOT NULL,
  specification text,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit varchar(24) NOT NULL DEFAULT 'un',
  weight_kg numeric(14,3) CHECK (weight_kg IS NULL OR weight_kg >= 0),
  unit_price numeric(14,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total numeric(14,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  price_source varchar(32) NOT NULL DEFAULT 'manual_unverified',
  stock_status varchar(32) NOT NULL DEFAULT 'not_checked',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_order_draft_items_order_idx
  ON crm_order_draft_items (order_id, position, created_at);

CREATE TABLE IF NOT EXISTS crm_order_draft_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES crm_order_drafts(id) ON DELETE CASCADE,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  event_type varchar(48) NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_order_draft_events_order_idx
  ON crm_order_draft_events (order_id, created_at DESC);
