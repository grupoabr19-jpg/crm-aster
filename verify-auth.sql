SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name='password_hash';
SELECT email, role, (password_hash IS NOT NULL) AS has_password FROM users WHERE email IN ('thiago.almeida@grupoabr.com.br','pietra.leite@grupoabr.com.br');
