ALTER TABLE users
  ADD COLUMN IF NOT EXISTS availability_status varchar(16) NOT NULL DEFAULT 'available';

ALTER TABLE users
  ADD CONSTRAINT users_availability_status_check
  CHECK (availability_status IN ('available','unavailable')) NOT VALID;

ALTER TABLE crm_conversation_transfers
  ADD COLUMN IF NOT EXISTS territorial_assignee text,
  ADD COLUMN IF NOT EXISTS availability_at_transfer varchar(24),
  ADD COLUMN IF NOT EXISTS transfer_result varchar(24);

ALTER TABLE crm_tasks
  ADD COLUMN IF NOT EXISTS region_name text,
  ADD COLUMN IF NOT EXISTS responsible_seller text,
  ADD COLUMN IF NOT EXISTS handled_by text,
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS contact_phone varchar(40),
  ADD COLUMN IF NOT EXISTS contact_city text,
  ADD COLUMN IF NOT EXISTS business_reason text,
  ADD COLUMN IF NOT EXISTS business_need text,
  ADD COLUMN IF NOT EXISTS conversation_summary text,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_by text,
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS crm_tasks_callback_queue_idx
  ON crm_tasks(status,due_at,assigned_to) WHERE conversation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS crm_conversation_transfers_type_idx
  ON crm_conversation_transfers(transfer_kind,created_at DESC);
