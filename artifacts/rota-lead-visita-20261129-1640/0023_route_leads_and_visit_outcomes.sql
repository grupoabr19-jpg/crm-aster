ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS route_stop_id uuid REFERENCES radar_route_stops(id) ON DELETE SET NULL;
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS route_stop_id uuid REFERENCES radar_route_stops(id) ON DELETE SET NULL;
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES crm_opportunities(id) ON DELETE SET NULL;
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS sale_outcome varchar(24);
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS loss_reason text;
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS location_accuracy numeric(10,2);
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS photo_data bytea;
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS photo_mime varchar(64);
ALTER TABLE radar_visits ADD COLUMN IF NOT EXISTS photo_name text;

CREATE UNIQUE INDEX IF NOT EXISTS crm_opportunities_route_stop_unique ON crm_opportunities(route_stop_id) WHERE route_stop_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS radar_visits_route_stop_idx ON radar_visits(route_stop_id,visited_at DESC);
