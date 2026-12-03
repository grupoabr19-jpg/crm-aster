ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_purchase_at timestamptz;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS reactivation_status varchar(24) NOT NULL DEFAULT 'inactive';
ALTER TABLE crm_quotes ADD COLUMN IF NOT EXISTS sent_at timestamptz;
CREATE INDEX IF NOT EXISTS contacts_reactivation_idx ON contacts(last_purchase_at,reactivation_status);
