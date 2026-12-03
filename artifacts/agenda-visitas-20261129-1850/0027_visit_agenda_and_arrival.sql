ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS arrived_at timestamptz;
ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS arrival_latitude numeric(10,7);
ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS arrival_longitude numeric(10,7);
ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS arrival_accuracy numeric(10,2);
ALTER TABLE radar_route_stops ADD COLUMN IF NOT EXISTS arrival_by text;
CREATE INDEX IF NOT EXISTS radar_route_stops_appointment_idx ON radar_route_stops(appointment_at,status);
