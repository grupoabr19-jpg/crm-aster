ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;

INSERT INTO users (open_id, name, email, login_method, role, password_hash)
VALUES
('local:thiago.almeida@grupoabr.com.br', 'Thiago Almeida', 'thiago.almeida@grupoabr.com.br', 'local', 'admin', 'scrypt$74043b6651221742c88d4da4243d6ac7$b30f91989661197b8cab375026f953c91a2727dd2bc02ee664883e6c72553dc23397092dab81d984e9fb9a1b26dd5252f39ea9e2c6719908ba2dd9afbd6c1840'),
('local:pietra.leite@grupoabr.com.br', 'Pietra Leite', 'pietra.leite@grupoabr.com.br', 'local', 'admin', 'scrypt$4883f3716a2b4e87d65a9ef46e075d4a$cdaa3dc0a28eadb7e830d302bcc2f699122b21b1588783cdca617c6e33c1b263294b54d728266e078a4056cf43746c1f64367cac7aac7118ae5fbd389d5a22bb')
ON CONFLICT (open_id) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash;
