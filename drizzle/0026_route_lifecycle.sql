ALTER TABLE radar_routes ADD COLUMN IF NOT EXISTS start_time time NOT NULL DEFAULT '08:00';
ALTER TABLE radar_routes ADD COLUMN IF NOT EXISTS default_visit_duration_minutes integer NOT NULL DEFAULT 30;
ALTER TABLE radar_routes ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE radar_routes ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS radar_route_events (
  id bigserial PRIMARY KEY,
  route_id uuid NOT NULL REFERENCES radar_routes(id) ON DELETE CASCADE,
  event_type varchar(32) NOT NULL,
  previous_status varchar(24),
  new_status varchar(24),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_route_events_route_idx ON radar_route_events(route_id,created_at DESC);
