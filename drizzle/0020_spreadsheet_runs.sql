CREATE OR REPLACE FUNCTION crm_import_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT regexp_replace(translate(lower(coalesce(value,'')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]', '', 'g')
$$;
CREATE TABLE IF NOT EXISTS spreadsheet_runs (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 actor text NOT NULL, config jsonb NOT NULL, config_hash text NOT NULL,
 total_rows integer NOT NULL CHECK(total_rows > 0), total_chunks integer NOT NULL,
 status text NOT NULL DEFAULT 'processing', created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE TABLE IF NOT EXISTS spreadsheet_chunks (
 run_id uuid NOT NULL REFERENCES spreadsheet_runs(id), chunk_index integer NOT NULL,
 payload_hash text NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(run_id,chunk_index)
);
CREATE INDEX IF NOT EXISTS spreadsheet_runs_org_date ON spreadsheet_runs(organization_id,created_at DESC);
CREATE INDEX IF NOT EXISTS contacts_import_code ON contacts(organization_id,crm_import_key(external_code));
CREATE INDEX IF NOT EXISTS contacts_import_name ON contacts(organization_id,crm_import_key(display_name));
CREATE INDEX IF NOT EXISTS contacts_import_legal_name ON contacts(organization_id,crm_import_key(legal_name));
ALTER TABLE production_orders ADD COLUMN IF NOT EXISTS contact_id uuid REFERENCES contacts(id);
CREATE TABLE IF NOT EXISTS production_import_lines (
 organization_id uuid NOT NULL REFERENCES organizations(id), order_number varchar(80) NOT NULL,
 line_key text NOT NULL, contact_id uuid NOT NULL REFERENCES contacts(id),
 record_data jsonb NOT NULL, run_id uuid NOT NULL REFERENCES spreadsheet_runs(id), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,order_number,line_key)
);
CREATE INDEX IF NOT EXISTS production_import_lines_contact ON production_import_lines(contact_id);
CREATE TABLE IF NOT EXISTS imported_form_responses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 contact_id uuid NOT NULL REFERENCES contacts(id), fingerprint text NOT NULL, record_data jsonb NOT NULL,
 run_id uuid NOT NULL REFERENCES spreadsheet_runs(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,fingerprint)
);
CREATE TABLE IF NOT EXISTS spreadsheet_row_targets (
 run_id uuid NOT NULL REFERENCES spreadsheet_runs(id), target_key text NOT NULL, payload_hash text NOT NULL,
 PRIMARY KEY(run_id,target_key)
);
CREATE TABLE IF NOT EXISTS spreadsheet_failures (
 run_id uuid NOT NULL REFERENCES spreadsheet_runs(id), chunk_index integer NOT NULL,
 message text NOT NULL, failed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(run_id,chunk_index)
);
