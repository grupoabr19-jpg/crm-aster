ALTER TABLE crm_bot_executions
  ADD COLUMN IF NOT EXISTS trigger_external_id text;

ALTER TABLE crm_bot_executions
  DROP CONSTRAINT IF EXISTS crm_bot_executions_flow_id_external_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS crm_bot_executions_flow_trigger_unique
  ON crm_bot_executions(flow_id,trigger_external_id)
  WHERE trigger_external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS crm_bot_executions_flow_external_legacy_unique
  ON crm_bot_executions(flow_id,external_key)
  WHERE trigger_external_id IS NULL;

ALTER TABLE crm_ai_decisions
  ADD COLUMN IF NOT EXISTS source_message_id text;

CREATE UNIQUE INDEX IF NOT EXISTS crm_ai_decisions_conversation_source_message_unique
  ON crm_ai_decisions(conversation_id,source_message_id)
  WHERE source_message_id IS NOT NULL;

INSERT INTO crm_bot_flows
  (organization_id,name,description,trigger_type,trigger_config,nodes,edges,status,published_at)
SELECT
  org.id,
  'Resposta automática fora do expediente',
  'Informa clientes quando a mensagem chega fora do horário comercial.',
  'outside_hours',
  '{"start":"07:24","end":"17:00","timezone":"America/Sao_Paulo"}'::jsonb,
  '[
    {"id":"start","type":"start","title":"Início","position":{"x":120,"y":80},"data":{"title":"Início"}},
    {"id":"outside-hours-reply","type":"message","title":"Avisar fora do expediente","content":"Olá! Estamos fora do expediente agora. Recebemos sua mensagem e retornaremos assim que possível, no próximo horário de atendimento. - Grupo ABR","position":{"x":120,"y":220},"data":{"title":"Avisar fora do expediente","content":"Olá! Estamos fora do expediente agora. Recebemos sua mensagem e retornaremos assim que possível, no próximo horário de atendimento. - Grupo ABR"}}
  ]'::jsonb,
  '[{"id":"start-outside-hours-reply","source":"start","target":"outside-hours-reply","sourceHandle":"default"}]'::jsonb,
  'published',
  now()
FROM (SELECT id FROM organizations ORDER BY created_at LIMIT 1) org
WHERE NOT EXISTS (
  SELECT 1 FROM crm_bot_flows
  WHERE organization_id=org.id
    AND name='Resposta automática fora do expediente'
);
