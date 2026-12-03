CREATE TABLE IF NOT EXISTS radar_message_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  route_id uuid REFERENCES radar_routes(id) ON DELETE SET NULL,
  route_stop_id uuid REFERENCES radar_route_stops(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  kind varchar(32) NOT NULL,
  channel varchar(24) NOT NULL DEFAULT 'whatsapp',
  recipient text NOT NULL,
  message text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  external_id text,
  error_message text,
  sent_by text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_message_dispatches_route_idx ON radar_message_dispatches(route_id,created_at DESC);
CREATE INDEX IF NOT EXISTS radar_message_dispatches_contact_idx ON radar_message_dispatches(contact_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS radar_message_dispatches_stop_kind_sent_unique
  ON radar_message_dispatches(route_stop_id,kind) WHERE route_stop_id IS NOT NULL AND status='sent' AND kind IN ('confirmation','reminder');
