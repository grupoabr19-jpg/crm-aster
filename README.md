# CRM Grupo ABR

CRM comercial independente, executado na VM do Grupo ABR com PostgreSQL local, Redis e integração opcional com a Evolution API.

## Desenvolvimento

```bash
pnpm install
pnpm dev
```

O acesso é local, por e-mail e senha. As credenciais são armazenadas no banco apenas como hash. Nunca comite `.env` ou credenciais.
