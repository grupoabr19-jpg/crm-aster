ALTER TABLE contacts ADD COLUMN IF NOT EXISTS legal_name text;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS cnpj varchar(32);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source_kind varchar(40);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_purchase_at timestamptz;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS inactive_since timestamptz;
CREATE INDEX IF NOT EXISTS contacts_cnpj_idx ON contacts(cnpj);
