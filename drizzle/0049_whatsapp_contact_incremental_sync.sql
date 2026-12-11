CREATE TABLE IF NOT EXISTS crm_evolution_contact_sync_state (
  evolution_instance_name text PRIMARY KEY,
  initial_sync_completed_at timestamptz,
  last_contact_webhook_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Existing profile contact caches were already populated from Evolution.
-- Mark them as initialized so the new UI serves them without another full scan.
INSERT INTO crm_evolution_contact_sync_state(
  evolution_instance_name,initial_sync_completed_at,last_contact_webhook_at,updated_at
)
SELECT evolution_instance_name,max(last_seen_at),max(last_seen_at),now()
FROM crm_evolution_contacts
GROUP BY evolution_instance_name
ON CONFLICT(evolution_instance_name) DO UPDATE
SET initial_sync_completed_at=coalesce(
      crm_evolution_contact_sync_state.initial_sync_completed_at,
      excluded.initial_sync_completed_at
    ),
    last_contact_webhook_at=greatest(
      crm_evolution_contact_sync_state.last_contact_webhook_at,
      excluded.last_contact_webhook_at
    ),
    updated_at=now();

CREATE INDEX IF NOT EXISTS crm_evolution_contacts_incremental_idx
  ON crm_evolution_contacts(evolution_instance_name,last_seen_at,external_id);
