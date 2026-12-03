# Operação do CRM Aster

Identifique cada release pelo commit, pela versão de `package.json` e pela última migração aplicada. Guarde o artefato anterior com o mesmo registro.

## Homologação

O serviço em `deploy/abr-crm-aster-staging.service` usa a porta 3100 por padrão. Instale o artefato gerado por `pnpm build` e as dependências em `/opt/abr-crm-aster-staging/current`. Configure `DATABASE_URL`, `FRONTEND_URL`, `ADMIN_EMAILS` e um `SESSION_SECRET` exclusivo no arquivo de ambiente indicado na unidade. Instale e inicie a unidade depois de criar e migrar o banco de homologação.

Use um serviço systemd e diretório próprios, porta e domínio exclusivos, banco e usuário PostgreSQL exclusivos e segredo de sessão próprio. Configure uma instância Evolution de teste com destinatários controlados. Use uma base de teste e mantenha desativados os disparos automáticos durante a preparação. Confirme a identidade do banco, a URL da API e a instância Evolution antes do primeiro teste.

## Backup

As unidades em `deploy/` agendam o backup para 04h no horário de São Paulo. Instale o script no caminho indicado na unidade, preencha `/opt/abr-crm-aster/backup.env` e rode `systemctl start abr-crm-aster-backup.service` para validar a execução inicial. Depois habilite `abr-crm-aster-backup.timer` com `systemctl enable --now`.

Configure `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSFILE` e `BACKUP_DIR` para a conta que executará o backup. Restrinja acesso ao arquivo de senha e ao diretório de destino. Agende `bash tools/backup-postgres.sh` no systemd ou cron diariamente e acompanhe falhas pelo log do agendador. Envie as cópias a armazenamento protegido fora do servidor com retenção definida pelo responsável pelo serviço.

O script confere se o catálogo do arquivo pode ser lido. Para validar os dados, restaure periodicamente em um banco descartável e vazio com `pg_restore --exit-on-error --no-owner --no-privileges`, indicando o banco de destino com `--dbname`. Confira login, clientes, conversas e dados comerciais.

## Migrações e rollback

1. Inventarie as migrações aplicadas no destino. Confira também os arquivos SQL em `drizzle/` e o journal, que não deve ser usado como única evidência do estado atual.
2. Gere o backup pré-deploy. Aplique em homologação os SQL pendentes em ordem numérica e interrompa no primeiro erro. Registre o resultado por arquivo e valide os fluxos afetados antes de promover a release.
3. Em caso de falha, suspenda novas escritas e registre o ponto de falha. Se o esquema continuar compatível, volte o serviço para o artefato anterior e valide o acesso.
4. Se a versão anterior exigir o esquema original, restaure o backup pré-deploy em um banco novo e valide o serviço contra ele. Reconcilie as escritas posteriores ao backup antes de trocar o destino da produção.
