ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS invoice_number text;
ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS invoice_issued_at timestamptz;
ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS shipment_tracking text;
ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS shipped_at timestamptz;
ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS delivery_notes text;

ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES crm_opportunities(id) ON DELETE SET NULL;
ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS message text;
ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS response text;
ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS response_at timestamptz;
ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE crm_followups ADD COLUMN IF NOT EXISTS sent_by text;

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS reactivation_last_contact_at timestamptz;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS reactivation_response text;
CREATE UNIQUE INDEX IF NOT EXISTS crm_followups_contact_pending_unique ON crm_followups(contact_id) WHERE status='pending';

CREATE TABLE IF NOT EXISTS crm_campaign_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid REFERENCES crm_campaigns(id) ON DELETE SET NULL,
  followup_id uuid REFERENCES crm_followups(id) ON DELETE SET NULL,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  message text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  external_id text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_campaign_dispatches_followup_unique ON crm_campaign_dispatches(followup_id) WHERE followup_id IS NOT NULL AND status='sent';
CREATE UNIQUE INDEX IF NOT EXISTS crm_campaign_dispatches_campaign_contact_unique ON crm_campaign_dispatches(campaign_id,contact_id) WHERE campaign_id IS NOT NULL AND status='sent';
CREATE INDEX IF NOT EXISTS crm_campaign_dispatches_contact_idx ON crm_campaign_dispatches(contact_id,created_at DESC);
