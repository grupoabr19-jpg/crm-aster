CREATE INDEX CONCURRENTLY IF NOT EXISTS contacts_normalized_phone_idx
  ON contacts (regexp_replace(coalesce(phone,''),'\D','','g'));
CREATE INDEX CONCURRENTLY IF NOT EXISTS production_orders_contact_date_idx
  ON production_orders (contact_id, order_date);
CREATE INDEX CONCURRENTLY IF NOT EXISTS crm_opportunities_contact_idx
  ON crm_opportunities (contact_id);
