CREATE TABLE IF NOT EXISTS crm_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(160) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'draft', message text NOT NULL,
  scheduled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crm_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES crm_campaigns(id) ON DELETE SET NULL, channel varchar(24) NOT NULL DEFAULT 'whatsapp',
  due_at timestamptz NOT NULL, status varchar(24) NOT NULL DEFAULT 'pending', notes text,
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS crm_followups_due_idx ON crm_followups(status,due_at);
CREATE TABLE IF NOT EXISTS crm_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES crm_orders(id) ON DELETE CASCADE,
  from_status varchar(32), to_status varchar(32) NOT NULL, note text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_order_events_order_idx ON crm_order_events(order_id,created_at DESC);
