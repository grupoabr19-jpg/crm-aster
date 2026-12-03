CREATE TABLE IF NOT EXISTS crm_departments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(120) NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS crm_department_members (department_id uuid NOT NULL REFERENCES crm_departments(id) ON DELETE CASCADE, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(department_id,user_id));
INSERT INTO crm_departments(name) VALUES ('Marketing') ON CONFLICT(name) DO NOTHING;
INSERT INTO crm_department_members(department_id,user_id)
SELECT d.id,u.id FROM crm_departments d CROSS JOIN users u WHERE d.name='Marketing' AND lower(u.email) IN ('thiago.almeida@grupoabr.com.br','pietra.leite@grupoabr.com.br') ON CONFLICT DO NOTHING;
