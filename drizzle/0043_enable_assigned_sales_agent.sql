UPDATE crm_ai_agents a
SET activation = jsonb_set(
  COALESCE(a.activation, '{}'::jsonb),
  '{newMessage}',
  'true'::jsonb,
  true
),
updated_at = now()
WHERE a.name = 'Atendimento inicial Grupo ABR'
  AND a.agent_type = 'triage'
  AND a.activation->>'newMessage' = 'false';
