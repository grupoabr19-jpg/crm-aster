CREATE TABLE IF NOT EXISTS crm_lifecycle_automation_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind varchar(32) NOT NULL CHECK (kind IN ('nps', 'delivery_confirmation')),
  name varchar(160) NOT NULL,
  purpose text NOT NULL DEFAULT '',
  trigger_type varchar(40) NOT NULL,
  message text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, kind)
);

CREATE TABLE IF NOT EXISTS crm_lifecycle_automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES crm_lifecycle_automation_templates(id) ON DELETE RESTRICT,
  event_id text NOT NULL,
  source_type varchar(24) NOT NULL CHECK (source_type IN ('opportunity', 'order')),
  source_id uuid NOT NULL,
  conversation_id uuid REFERENCES crm_conversations(id) ON DELETE SET NULL,
  order_id uuid REFERENCES crm_orders(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  seller_name text,
  department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  evolution_instance_name varchar(40),
  external_key text,
  recipient text,
  message text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'responded', 'failed')),
  external_message_id text,
  response_kind varchar(32),
  response_text text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  responded_at timestamptz,
  UNIQUE (template_id, event_id)
);

CREATE INDEX IF NOT EXISTS crm_lifecycle_runs_created_idx
  ON crm_lifecycle_automation_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS crm_lifecycle_runs_conversation_idx
  ON crm_lifecycle_automation_runs(conversation_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_lifecycle_runs_message_idx
  ON crm_lifecycle_automation_runs(evolution_instance_name, external_message_id)
  WHERE external_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm_service_surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL UNIQUE REFERENCES crm_lifecycle_automation_runs(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES crm_conversations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  seller_name text,
  department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  score integer CHECK (score BETWEEN 0 AND 10),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);
CREATE INDEX IF NOT EXISTS crm_service_surveys_department_idx
  ON crm_service_surveys(department_id, responded_at DESC);
CREATE INDEX IF NOT EXISTS crm_service_surveys_seller_idx
  ON crm_service_surveys(seller_name, responded_at DESC);

CREATE TABLE IF NOT EXISTS crm_delivery_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL UNIQUE REFERENCES crm_lifecycle_automation_runs(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES crm_orders(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES crm_conversations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  seller_name text,
  department_id uuid REFERENCES crm_departments(id) ON DELETE SET NULL,
  response_type varchar(32) NOT NULL DEFAULT 'pending'
    CHECK (response_type IN ('pending', 'confirmed', 'divergence', 'missing', 'delivery_problem')),
  issue_status varchar(24) NOT NULL DEFAULT 'not_applicable'
    CHECK (issue_status IN ('not_applicable', 'awaiting_details', 'open', 'resolved')),
  details text,
  resolved_by integer REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);
CREATE INDEX IF NOT EXISTS crm_delivery_confirmations_status_idx
  ON crm_delivery_confirmations(issue_status, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_delivery_confirmations_seller_idx
  ON crm_delivery_confirmations(seller_name, created_at DESC);

CREATE TABLE IF NOT EXISTS crm_lifecycle_automation_template_history (
  id bigserial PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES crm_lifecycle_automation_templates(id) ON DELETE CASCADE,
  changed_by integer REFERENCES users(id) ON DELETE SET NULL,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_sales_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  scope_type varchar(16) NOT NULL CHECK (scope_type IN ('general', 'sector', 'seller')),
  scope_key text NOT NULL DEFAULT '',
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, month, scope_type, scope_key),
  CHECK ((scope_type = 'general' AND scope_key = '') OR (scope_type <> 'general' AND length(trim(scope_key)) > 0))
);
CREATE INDEX IF NOT EXISTS crm_sales_targets_period_idx
  ON crm_sales_targets(organization_id, month, scope_type);

CREATE TABLE IF NOT EXISTS crm_sales_target_history (
  id bigserial PRIMARY KEY,
  target_id uuid NOT NULL REFERENCES crm_sales_targets(id) ON DELETE CASCADE,
  changed_by integer REFERENCES users(id) ON DELETE SET NULL,
  before_amount numeric(14,2),
  after_amount numeric(14,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO crm_lifecycle_automation_templates
  (organization_id, kind, name, purpose, trigger_type, message, variables)
SELECT id, 'nps', 'Pesquisa de satisfação pós-atendimento',
  'Medir a experiência do cliente depois do encerramento do atendimento.',
  'after_sales_closed',
  'Olá, {nome}! Como você avalia o atendimento recebido? Responda com uma nota de 0 a 10. Se quiser, inclua um comentário após a nota (ex.: 10 - atendimento excelente).',
  '["nome","vendedor"]'::jsonb
FROM organizations
ON CONFLICT (organization_id, kind) DO NOTHING;

INSERT INTO crm_lifecycle_automation_templates
  (organization_id, kind, name, purpose, trigger_type, message, variables)
SELECT id, 'delivery_confirmation', 'Confirmação de entrega',
  'Confirmar o recebimento do pedido e registrar divergências.',
  'order_delivered',
  'Olá, {nome}! O pedido {pedido} foi registrado como entregue. Responda: 1 - Recebi tudo corretamente; 2 - Recebi, mas houve divergência; 3 - Faltou produto ou volume; 4 - Houve outro problema na entrega.',
  '["nome","pedido","vendedor"]'::jsonb
FROM organizations
ON CONFLICT (organization_id, kind) DO NOTHING;
