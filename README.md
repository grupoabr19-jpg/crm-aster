# CRM Grupo ABR — primeira fatia navegável

Protótipo responsivo em React/TypeScript com autenticação Manus OAuth do starter, clientes fictícios, Kanban comercial, roteamento demonstrativo e cenário fictício de pedido + primeira NF.

## Estado desta entrega

O que está demonstrado: interface navegável em português, busca de clientes, criação de lead apenas na sessão, movimentação de etapa no Kanban, simulação de roteamento por município/UF/segmento/função e cenário de venda com pedido, primeira NF e pós-venda fictícios. Todos os registros vêm de `client/src/lib/crm/fixtures.ts`; as regras didáticas ficam em `client/src/lib/crm/routing.ts` e têm testes em `client/src/lib/crm/routing.test.ts`.

O que ainda não está conectado: PocketBase, Aster, WhatsApp, IA, importações, armazenamento durável ou envio de mensagens. Os dados e as mudanças locais não persistem ao recarregar. PocketBase será considerado quando uma VM/endereço e suas regras de acesso forem definidos; PocketBase usa SQLite embutido, não PostgreSQL. O MySQL gerenciado que veio com o starter permanece sem uso, sem tabelas comerciais ou migrações de CRM.

A aplicação exige uma sessão Manus OAuth real para abrir a área comercial. Não há usuário de demonstração fictício. Um erro de configuração/aceitação do OAuth precisa ser resolvido pelo ambiente do projeto; o protótipo não contorna autenticação.

## Execução e verificação

No ambiente Manus WebDev, o runtime gerenciado inicia o servidor. Em desenvolvimento local com Node/pnpm instalados, execute `pnpm install` e `pnpm dev` (porta padrão 3000; respeita `PORT`). A variável de ambiente de autenticação é fornecida pelo ambiente WebDev; não comite tokens ou credenciais em `.env`.

Use `pnpm check` para tipos, `pnpm test` para testes e `pnpm build` para build de servidor e frontend. As fixtures são deliberadamente identificadas com protocolos `ABR-DEMO-*`, pedidos `PED-DEMO-*` e NFs `NF-DEMO-*`.

## Integração PocketBase futura

Defina primeiro a VM, URL HTTPS, backups/restauração, acesso administrativo restrito e regras por coleção/perfil. Depois, implemente um adaptador de dados em `client/src/lib/crm/` ou no servidor de aplicação de acordo com o modelo de sessão e as regras de acesso; não exponha credencial de superusuário no navegador. Até essa integração estar configurada e homologada, a faixa superior do protótipo informa que o ambiente é somente demonstrativo.
