CREATE TABLE IF NOT EXISTS crm_ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(120) NOT NULL UNIQUE,
  agent_type varchar(24) NOT NULL, provider varchar(40) NOT NULL, model varchar(120) NOT NULL,
  objective text NOT NULL DEFAULT '', instructions text NOT NULL DEFAULT '', knowledge_context text NOT NULL DEFAULT '',
  temperature numeric(3,2) NOT NULL DEFAULT 0.10, enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO crm_ai_agents(name,agent_type,provider,model,objective,instructions) VALUES
('Triagem e roteamento','triage','Groq','openai/gpt-oss-20b','Classificar o lead e coletar dados básicos','Nunca prometer preço ou prazo. Encaminhar questões técnicas para o especialista.'),
('Especialista e fechamento','specialist','DeepSeek','deepseek-v4-pro','Resolver dúvidas técnicas e apoiar cotações','Confirmar dados do CRM antes de prometer preço, prazo ou condição comercial.')
ON CONFLICT(name) DO NOTHING;
