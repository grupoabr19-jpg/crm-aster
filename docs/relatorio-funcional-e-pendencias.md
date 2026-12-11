# CRM Aster — funcionamento, telas e pendências

**Levantamento:** 10 de dezembro de 2026
**Escopo:** CRM principal, painel de TV, Radar Comercial separado, integrações e verificações locais.

## 1. Resumo executivo

O CRM principal é uma aplicação própria: React/Vite no navegador, Express com tRPC no servidor e PostgreSQL como banco de dados. A Evolution API é o gateway de WhatsApp. O Radar Comercial aparece em duas formas: uma interface incorporada no CRM, ligada às rotas do backend principal, e uma aplicação independente dentro da pasta `Radar comercial`, com servidor, autenticação e configuração de banco próprios. O painel de TV também é uma aplicação separada.

**Não encontrei integração Base44 implementada no código examinado.** A autenticação do CRM é local e não há SDK, endpoint ou adaptador Base44 identificado. A integração precisa ser projetada e homologada; não deve ser presumida a partir de documentação antiga.

Há uma nova variável chamada `EXECUTAVEL_API_PROSPECTS` no ambiente local do Radar. O nome da variável foi conferido sem ler ou copiar seu valor. **O código atual não referencia essa variável**, não chama esse endpoint e não importa a aba `Prospecção Comercial`. Portanto, a API informada ainda não está comprovadamente ligada à entrada de prospects.

### Verificações locais feitas nesta validação

| Verificação | Resultado |
| --- | --- |
| `pnpm check` do CRM | Passou |
| `pnpm build` do CRM | Passou; bundle principal com cerca de 1,93 MB, acima do limite de aviso de 500 kB do Vite |
| `pnpm test` do CRM | 118/121 passaram; 3 falharam em expectativas de testes que não refletem o comportamento/forma de retorno atual |
| Testes completos do Radar independente | A validação anterior foi parcial; a suíte completa ficou bloqueada pela ausência de `exceljs` no checkout |
| Testes visuais com usuário autenticado | Não executados: não havia página do navegador compartilhada nem sessão de teste |
| VM, banco de produção, QR e envio/recebimento real de WhatsApp | Não acessados/testados nesta validação |
| API de prospects do Google Sheets | Não chamada; o URL/valor do ambiente não foi reproduzido |

O workspace já continha alterações e arquivos não commitados antes da criação deste relatório. **Este documento não certifica que o build local, os arquivos alterados ou os dados locais correspondem ao artefato e banco em produção.**

## 2. Arquitetura e fluxo de dados

```text
Navegador
  └─ React/Vite
       ├─ /api/trpc ── Express/tRPC ── PostgreSQL do CRM
       ├─ /api/radar ── backend Radar embutido no CRM
       └─ iframe do Radar ── APIs do CRM

CRM ── REST autenticada ── Evolution API
CRM ◀── webhook autenticado ── Evolution API
CRM ── provedores configurados ── serviços de IA

Radar Comercial independente ── PostgreSQL/configuração próprios
Painel comercial TV ── IndexedDB local do navegador e integração Manus opcional
```

### CRM principal

- A navegação ativa, o login e o shell estão em [`Service.tsx`](../client/src/pages/Service.tsx). As abas são estado da interface, não URLs independentes; recarregar ou compartilhar a URL não preserva necessariamente a tela selecionada.
- O servidor registra health, webhook da Evolution, API Radar e tRPC em [`server/_core/index.ts`](../server/_core/index.ts). Os procedimentos e regras de acesso estão em [`server/routers.ts`](../server/routers.ts).
- O PostgreSQL é acessado por [`server/db.ts`](../server/db.ts), com uso de `pg` e SQL direto além do Drizzle. [`drizzle/schema.ts`](../drizzle/schema.ts) descreve apenas parte do sistema; as migrações em [`drizzle/`](../drizzle) são parte importante do esquema operacional. A aplicação não deve ser atualizada por `db:push` sem comparar schema e migrações.
- O login do CRM é local, com senha armazenada em scrypt e sessão assinada, conforme [`server/_core/localAuth.ts`](../server/_core/localAuth.ts). Não é Base44, Google OAuth ou o login do Radar independente.
- A Evolution é consumida pelo cliente em [`server/evolution.ts`](../server/evolution.ts); associação e status de instâncias por usuário estão em [`server/evolutionInstances.ts`](../server/evolutionInstances.ts). O CRM recebe eventos na rota de webhook registrada em [`server/_core/index.ts`](../server/_core/index.ts).

### Aplicações separadas

- **Radar incorporado:** [`RadarComercial.tsx`](../client/src/components/RadarComercial.tsx) embute HTML, CSS e JavaScript do diretório [`client/src/radar-reference/`](../client/src/radar-reference) em um iframe; o código transforma chamadas para `/api/radar`. O backend integrado está em [`server/radarFrontend.ts`](../server/radarFrontend.ts) e [`server/radar.ts`](../server/radar.ts).
- **Radar independente:** [`Radar comercial/server/index.js`](<../Radar comercial/server/index.js>) é um servidor Express separado, com autenticação própria e `DATABASE_URL` independente, configurado em [`Radar comercial/render.yaml`](<../Radar comercial/render.yaml>). Ele tem seu próprio conjunto de tabelas e importador.
- **Painel de TV:** [`painel_comercial_tv/client/src/pages/Home.tsx`](<../painel_comercial_tv/client/src/pages/Home.tsx>) e [`painel_comercial_tv/client/src/storage/localStore.ts`](<../painel_comercial_tv/client/src/storage/localStore.ts>) mostram um painel alimentado por planilhas importadas para o IndexedDB daquele navegador. Isso não o torna uma tela do CRM nem uma base compartilhada. A autenticação Manus é distinta; não comprova integração Base44.

### Base44 e integração recomendada

Antes de conectar Base44, decidir qual sistema é o dono de clientes, prospects, pedidos e faturamento. Se Base44 for a origem mestre de clientes/pedidos:

1. Criar integração **servidor-servidor** com credenciais guardadas somente no servidor.
2. Definir IDs externos estáveis e regras de associação, com CNPJ normalizado como identificador comercial prioritário quando disponível.
3. Implementar upsert idempotente, validação, logs, retentativas, relatório de rejeições e política de conflito.
4. Começar com sincronização somente-leitura e comparar contagens antes de habilitar qualquer escrita de volta.
5. Manter a Evolution como transporte de WhatsApp e o CRM como sistema de atendimento/histórico, se essa for a divisão de responsabilidade aprovada.

Não conectar o navegador diretamente ao banco Base44/PostgreSQL. O contrato/API específico do Base44 não está neste repositório, então essa integração ainda precisa de especificação e homologação.

## 3. Telas do CRM principal

### Login e estrutura comum

O login pede e-mail e senha locais; falhas de autenticação/conexão aparecem na própria tela. Depois de entrar, o menu lateral recolhível mostra as áreas abaixo. O topo exibe usuário, papel, disponibilidade para atendimento e saída. O texto “Serviço ativo” é visual; não substitui uma verificação de health. A implementação está em [`Service.tsx`](../client/src/pages/Service.tsx).

### Dashboard gerencial

O menu abre quatro visões em [`ManagementDashboard.tsx`](../client/src/components/ManagementDashboard.tsx):

- **Atendimento:** KPIs de conversas abertas/em andamento/encerradas, transferências, contingência, atividade humana, retornos, SLA, tempos médios, satisfação e NPS. Inclui retornos comerciais, resumo por departamento e produtividade por colaborador.
- **Vendas:** faturamento importado, pedidos, ticket médio, peso, preço por kg, clientes ativos/novos, metas, comparação com período anterior, evolução e faturamento por setor.
- **Ranking comercial:** classificação por canal/grupo (Varejo, Atacado, Representantes e sucata), com realizado, meta, volume, pedidos, clientes e variação.
- **Outros dados / NPS:** painel de pesquisas e resultados de satisfação.

Filtros compartilhados: hoje, ontem, semana atual/anterior, últimos 7/30 dias, mês atual/anterior e período personalizado; departamento, colaborador e situação. Vendas e ranking acrescentam setor e vendedor. Os dados dependem dos registros do CRM e de importações de faturamento: “sem dados” não significa faturamento zero.

### Conversas

[`ConversationsWorkspace.tsx`](../client/src/components/ConversationsWorkspace.tsx) compõe a caixa de atendimento:

- **Minha fila:** estados *Entrada*, *Esperando* e *Finalizados*; pesquisa, ordenação por mais recente/mais antiga, atualização e seleção em lote para administradores.
- **Equipe:** diretório por departamento e membro; permite abrir conversas da instância do membro quando configurada.
- **Contatos:** agenda retornada pela instância WhatsApp do usuário, com indicadores de compra/conversas/oportunidades; o cache local é por perfil e complementa a sincronização incremental do servidor.
- **Painel da conversa:** timeline de mensagens e mídias, abas *Mensagens* e *Notas*, prioridade, SLA, etiquetas, status, automação, responsável, departamento e identificação do cliente.
- **Ações:** assumir atendimento humano, pausar/devolver IA, criar card, solicitar NPS, colocar em espera/finalizar, transferir, agendar/concluir retorno e responder pelo WhatsApp.
- **Pop-ups:** transferência com motivo/destino, agendamento de retorno, editor de etiquetas, criação de card e nota interna.

O envio real depende de uma instância Evolution configurada e de permissões de acesso à conversa. Os botões de anexo, resposta rápida e emoji aparecem no composer; não se deve assumir que cada botão tem fluxo funcional apenas por estar visível.

### Funil comercial

[`Pipeline.tsx`](../client/src/components/Pipeline.tsx) mostra pipeline selecionável, etapas em colunas e cards que podem ser arrastados entre etapas. O formulário rápido busca cliente por nome/código/CNPJ/telefone/cidade; cada card pode expandir para mostrar cliente, vendedor, valor, origem, conversa e próxima ação. O editor do card permite ajustar a oportunidade.

Dentro do card/perfil do cliente é possível abrir a janela de pedido em [`OrderDraftEditor.tsx`](../client/src/components/OrderDraftEditor.tsx): cliente, negociação, unidade, entrega/retirada, endereço, condição de pagamento, itens, quantidade, preço informado, peso, desconto, frete e observações. **O pedido é rascunho local do CRM; envio ao Aster está explicitamente indisponível** até existir contrato comercial, catálogo, preço, estoque e homologação do ERP.

### Radar Comercial incorporado

O menu abre as telas do template em [`client/src/radar-reference/index.html`](../client/src/radar-reference/index.html), com o JavaScript de [`client/src/radar-reference/app.js`](../client/src/radar-reference/app.js):

- **Visão geral:** indicadores, mapa da região, prospects prioritários, próxima rota e atividade recente.
- **Prospects:** fila pesquisável/filtrável por segmento e prioridade, painel de detalhes, aderência, potencial e distância.
- **Planejar rota:** rota/paradas, otimização, restrições, localização opcional, região/raio e prospects próximos.
- **Visitas:** histórico e registro de resultado, próxima ação e busca.
- **Territórios:** regiões, cidades e cobertura importadas.
- **Critérios e pesos:** configuração dos critérios de priorização.
- **Segmentos e CNAEs:** revisão de segmentos e classificação.

O menu lateral do CRM sincroniza as subabas do iframe. O template ainda contém valores e ilustrações iniciais estáticos; o JavaScript tenta substituí-los por respostas da API. Se a API falhar, deve-se evitar que esses valores de exemplo pareçam dados reais.

### Bots

[`BotsStudio.tsx`](../client/src/components/BotsStudio.tsx) lista fluxos com estado rascunho/publicado/pausado. Há atalhos para pesquisas de atendimento, entrega, SAC e NPS, além de criar/editar/excluir fluxo.

O editor visual usa blocos de início, mensagem, mídia, pergunta, condição e transferência para humano; permite escolher canal, gatilho e, em alguns gatilhos, parâmetros. Uma condição tem saídas Sim/Não. A publicação exige nome e fluxo conectado. **Atenção:** o texto/labels desta tela estão com caracteres corrompidos no código atual; ver seção de erros.

### Automações

[`LifecycleAutomations.tsx`](../client/src/components/LifecycleAutomations.tsx) exibe indicadores de pesquisas NPS e confirmação de entrega, templates ativos/inativos, disparos, entrega/leitura, respostas, avaliações e ocorrências. Administradores/supervisores editam templates e resolvem ocorrências; os demais perfis têm consulta. O histórico é alimentado pelo backend, não apenas pelo estado visual.

### Agentes de IA

[`AIAgents.tsx`](../client/src/components/AIAgents.tsx) tem duas abas:

- **Configuração:** lista e status de agentes; o assistente de edição/criação em [`AIStudio.tsx`](../client/src/components/AIStudio.tsx) tem seis etapas: Perfil, Comportamento, Conhecimento, Habilidades, Fluxo e Teste/ativação. Inclui bases/fontes de conhecimento, instruções, skills, fluxo, provedor/modelo e teste de resposta.
- **Auditoria:** decisões da IA vinculadas a conversas, com acesso condicionado ao papel/escopo do usuário.

Na caixa de conversas, a IA também pode ser ligada/desligada por perfil e pausada por atendimento. Uma credencial configurada não prova por si só que o provedor, modelo ou resposta estejam validados; usar teste de conexão e conversa de homologação.

### Clientes

[`ContactList.tsx`](../client/src/components/ContactList.tsx) pesquisa por nome, código, CNPJ ou cidade, permite cadastro rápido, importação para administrador e histórico de importações. A janela de perfil mostra identificação, território, vendedores, status, endereço, indicadores de compra e histórico de WhatsApp.

O painel de ações em [`CustomerActions.tsx`](../client/src/components/CustomerActions.tsx) cria card, cotação, follow-up, visita e abre WhatsApp; inclui pedidos/rascunhos ligados ao cliente. A associação, histórico e faturamento dependem da qualidade das importações e dos vínculos por identificador.

### Operação

[`Operations.tsx`](../client/src/components/Operations.tsx) tem quatro subabas:

- **Relatórios:** período de 7/30/90/365 dias; indicadores, desempenho por vendedor/departamento, funil, clientes, produtos e CNAEs; exportação CSV.
- **Campanhas:** criação de nome/mensagem, fila de reativação e disparo manual limitado a até 500 contatos, com registro de enviados/falhas/ignorados.
- **Pedidos / Pós-venda:** cards de pedido e mudança manual por faturado, enviado, entregue ou cancelado, com campos de nota, rastreio e entrega.
- **Follow-ups:** fila de clientes inativos, ação de envio pelo WhatsApp e registro de interesse/recusa.

O histórico de pedidos nessa área não equivale a uma integração de criação de pedido no ERP. Campanha agendada precisa de ajuste: hoje o botão apenas muda status, sem data/hora visível na tela nem rotina encontrada que processe campanhas por horário.

### Configurações

[`ServiceSettings.tsx`](../client/src/components/ServiceSettings.tsx) agrupa:

- **Minha conta:** Perfil e Preferências pessoais (assinatura, envio ao Enter, som, notificações e opções do composer).
- **Atendimento:** Atendentes, Setores, Canais, WhatsApp/Evolution, Horários, Etiquetas e Grupos.
- **Comercial:** Metas Comerciais.
- **Sistema:** Credenciais de IA, Importação de planilhas e Credenciais de acesso.

Janelas/editor disponíveis: criação/edição de setor/canal/horário/etiqueta/grupo, seleção de membros, edição de horário por dia, criação/teste/edição de chave de IA e administração de usuários/papéis.

Na configuração de Evolution, cada usuário consulta/cria/remove a instância, vê QR/código de pareamento, atualiza status e sincroniza o webhook. Isso testa a API/instância consultada; o teste final ainda é validar conexão do telefone e envio/recepção real.

### Importação de planilhas

[`SpreadsheetInspector.tsx`](../client/src/components/SpreadsheetInspector.tsx) aceita Excel, CSV, TSV e TXT até 100 MB; lê em Web Worker, permite escolher aba/linha de cabeçalho, modo e mapeamento de colunas, prévia, execução em lotes de até 2.000 linhas, progresso, retomada, falhas, histórico e exportação JSON do relatório. Modos apresentados: base principal, faturamento/reconciliação, margem e respostas de formulário. Também oferece atualização de territórios. A interface é mais ampla do que o importador simples descrito em documentação antiga.

## 4. Aplicações separadas

### Radar Comercial independente

O servidor em [`Radar comercial/server/index.js`](<../Radar comercial/server/index.js>) inclui health, login próprio, dashboard, lista/mapa/proximidade de prospects, clientes, rotas, visitas, importações e sincronização de planilha. O parser está em [`Radar comercial/server/importer.js`](<../Radar comercial/server/importer.js>); download e sincronização de Google Sheets estão em [`Radar comercial/server/google-sheet.js`](<../Radar comercial/server/google-sheet.js>) e [`Radar comercial/server/sheet-sync.js`](<../Radar comercial/server/sheet-sync.js>).

Essa integração existente:

- lê `GOOGLE_SHEET_URL`;
- exige link de `docs.google.com/spreadsheets/d/<id>` e exporta a planilha inteira como XLSX;
- sincroniza a matriz `Varejo` e, quando habilitada, `Base de clientes`;
- pode executar sincronização inicial no startup quando `AUTO_SYNC_GOOGLE_SHEET` está ativo.

**Ela não é o endpoint informado em `EXECUTAVEL_API_PROSPECTS` e não seleciona a aba `Prospecção Comercial`.** A busca no código confirmou que a variável nova não é referenciada. Assim, os novos clientes dessa aba não entram automaticamente na fila de prospects pelo fluxo atual. Não foi feita chamada ao endpoint nem exposto seu valor.

O servidor independente e o Radar embutido também não devem ser tratados como uma única base: o independente tem `DATABASE_URL` e tabelas próprias; o embutido usa as rotas do CRM. Decidir em qual banco o prospect deverá nascer e construir sincronização idempotente para o outro, se necessário.

### Painel comercial TV

O painel independente apresenta telas rotativas de indicadores comerciais, atendimento/visitas/NPS, rankings, evolução e carteira inativa. Importa arquivos no navegador e guarda os dados no IndexedDB local. Limpar armazenamento do navegador pode apagar esses dados não sincronizados. O backend Manus/OAuth é distinto do login do CRM e do Base44.

## 5. Erros e riscos que precisam de correção

| Prioridade | Problema observado | Evidência / consequência | Correção e aceite esperado |
| --- | --- | --- | --- |
| **P0 — integração de prospects** | `EXECUTAVEL_API_PROSPECTS` existe no ambiente do Radar, mas nenhuma rotina o lê. A aba `Prospecção Comercial` não está no sync atual. | O sync usa `GOOGLE_SHEET_URL` e os parsers de `Varejo`/`Base de clientes`; o endpoint de importação aceita arquivo/link de planilha, mas não consome a variável nova. | Criar ingestão server-side da resposta da API, validar esquema e aba/campos, normalizar CNPJ, aplicar upsert idempotente, preservar revisão humana, registrar lote/contagens/rejeições e incluir retry/timeout. Testar com resposta real sem publicar URL/chave. Confirmar destino: banco independente do Radar ou base única CRM. |
| **P0 — segredo em repositório** | Script de descoberta contém token fixo. | Um segredo versionado deve ser considerado exposto, mesmo sem aparecer neste relatório. | Rotacionar o token; remover fallback fixo e buscar segredo de variável segura; revisar histórico Git e evitar reproduzi-lo em logs/documentos. |
| **P1 — testes vermelhos** | 3 de 121 testes do CRM falham. | Dois testes em [`server/aiAgents.test.ts`](../server/aiAgents.test.ts) esperam SQL/objeto antigo; um em [`server/conversations.test.ts`](../server/conversations.test.ts) não espera os novos campos de automação persistidos. Isso torna o teste atual incapaz de proteger a lógica corretamente. | Revisar se os comportamentos atuais são os desejados; então atualizar expectativas de forma específica ou corrigir a lógica se houver regressão. Aceite: suíte completa verde, sem mascarar com remoção de assertions. |
| **P1 — português corrompido** | Há mojibake visível em telas e mensagens do backend. | Exemplos em [`BotsStudio.tsx`](../client/src/components/BotsStudio.tsx), [`ConversationsWorkspace.tsx`](../client/src/components/ConversationsWorkspace.tsx), [`server/conversations.ts`](../server/conversations.ts), [`server/lifecycleAutomations.ts`](../server/lifecycleAutomations.ts) e [`server/routers.ts`](../server/routers.ts): “InÃ­cio”, “NÃ£o”, “CondiÃ§Ã£o”, erros com acentos quebrados. | Corrigir origem/encoding para UTF-8 sem BOM conforme padrão do projeto e testar labels, mensagens de erro, botões e textos persistidos; não fazer conversão cega de arquivo inteiro sem revisar caracteres já corretos. |
| **P1 — health pode declarar sistema saudável incorretamente** | `getSystemHealth` retorna status geral com base somente no banco. | Em [`server/_core/health.ts`](../server/_core/health.ts), Evolution pode estar em erro e o status geral continuar `ok` se o banco estiver disponível. Monitoramento/deploy pode aprovar serviço sem WhatsApp acessível. | Definir dependências obrigatórias/opcionais e calcular `ok`/degradado/unhealthy a partir delas; cobrir banco e Evolution com testes. Expor componentes sem revelar segredo. |
| **P1 — configurações têm efeito colateral e status falso** | A consulta `serviceAdministration` altera o banco e marca canal online sem consultar conexão real. | [`serviceAdministrationSnapshot`](../server/serviceAdministration.ts) insere horário padrão e atualiza/cria canal Evolution com status `online` ao consultar a tela; chamada é por procedimento `protected`, disponível a qualquer usuário autenticado. O snapshot inclui e-mails/roles de toda a equipe. | Separar inicialização de leitura; executar seed por migração/rotina explícita. Derivar status do canal da conexão real. Restringir os dados pessoais por papel/necessidade e revisar permissões do endpoint. |
| **P1 — botão “Agendar” campanha não agenda envio** | A UI não coleta horário e o backend não foi encontrado processando campanhas agendadas. | [`Operations.tsx`](../client/src/components/Operations.tsx) muda estado para `scheduled`; `createCampaign` aceita `scheduledAt`, mas a UI não o envia. [`server/operations.ts`](../server/operations.ts) dispara somente quando `dispatchCampaign` é chamado; não foi localizada rotina de execução por `scheduled_at`. | Ou adicionar data/hora, fuso, fila e worker/idempotência, ou renomear ação para “Marcar como agendada” e explicar que o disparo continua manual. Testar pausa, cancelamento e execução única. |
| **P1 — artefato de deploy ambíguo** | O unit file e o build local apontam para artefatos distintos. | [`abr-crm-aster.service`](../abr-crm-aster.service) inicia `current/index.cjs`, enquanto o build local verificado produz `dist/index.js`. Há ainda bundle público com hash diferente do bundle local na verificação anterior. | Definir um único artefato/versionamento, verificar hash/build ID após deploy, validar migrações e health, e manter rollback. Não publicar o workspace sujo como se fosse uma release identificada. |
| **P1 — PostgreSQL `trust`** | Script de operação troca autenticação local por `trust`. | [`fix-pg-auth.sh`](../fix-pg-auth.sh) é arriscado em produção; uma regra mais permissiva pode permitir acesso sem senha sob as condições alcançadas pelo host. | Não executar sem revisão. Usar SCRAM/password, validar ordem das regras `pg_hba.conf` e testar conexão do CRM/Evolution com usuário de privilégio mínimo. |
| **P1 — endpoint de ambiente não validado** | O valor de `EXECUTAVEL_API_PROSPECTS` não foi lido/copiado nem chamado; o arquivo pode conter outros segredos. | A existência da variável foi verificada apenas pelo nome em [`Radar comercial/.env`](<../Radar comercial/.env>). Não foi validado status HTTP, formato JSON, permissões nem conteúdo da planilha. | Manter segredo fora do Git e do navegador; verificar em homologação com logs redigidos, limites, timeout e teste de payload. |
| **P2 — bundle grande** | Bundle principal de frontend com cerca de 1,93 MB minificado. | Build passa, mas o Vite avisa que excede 500 kB; aumenta download/parse, principalmente em dispositivos móveis. | Separar telas pesadas por import dinâmico e medir bundle/gzip e navegação real. Aceite: reduzir entrada inicial sem quebrar a navegação. |
| **P2 — teste e dependências do Radar independente** | Testes completos e interface-fonte do Radar não estão plenamente verificáveis neste checkout. | A suíte completa ficou bloqueada pela ausência de `exceljs` na validação anterior; parte da interface é servida de `dist`. | Instalar dependências conforme lockfile no ambiente correto, rodar a suíte completa e documentar/buildar a UI a partir da fonte, evitando depender somente de `dist`. |
| **P2 — status visual do Radar pode ser dado de exemplo** | O HTML inicial contém métricas/mapa ilustrativos que o JS tenta substituir pela API. | Em [`client/src/radar-reference/index.html`](../client/src/radar-reference/index.html), há conteúdo inicial estático; falha de carga precisa deixar isso claramente identificado como demonstração/indisponível. | Substituir placeholders por skeleton/loading e erro explícito; não mostrar números fictícios como se fossem produção. |

### Observação sobre os três testes que falham

1. `keeps explicit AI pause separate from attendant assignment`: a assertion procura um trecho de SQL antigo; a consulta atual usa `human_active` e mantém a atribuição. Confirmar a regra de negócio e alinhar o teste.
2. `keeps facts collected in earlier turns...`: `mergeCollected` agora retorna campos normalizados adicionais com `undefined`/valores padrão; o teste usa igualdade estrita com objeto antigo. Confirmar os defaults e testar com `toMatchObject` ou expectativa completa correta.
3. `scopes incoming messages...`: a persistência agora inclui `ai_mode`, `automation_state` e `automation_authorized`; atualizar expectativa após validar que o evento recebido deve iniciar pausado/manual.

Não classificar essas três falhas automaticamente como defeitos de produção: são falhas reais de suíte, mas a causa aparente é divergência entre as expectativas e o formato/SQL atual. Cada regra precisa de validação funcional antes da atualização do teste.

## 6. Infraestrutura e operação

Os artefatos de operação indicam Linux/systemd, Caddy com TLS, Node, PostgreSQL, Evolution API e Redis para a Evolution. O CRM usa porta configurada por `PORT` (padrão 3000); serviços e configuração da VM apontam Evolution na porta 8080. Docker e systemd têm caminhos de execução diferentes; padronizar o artefato antes de qualquer novo deploy.

O backup PostgreSQL validado fica local na VM com retenção finita, conforme os scripts de backup. Providenciar cópia externa e ensaio de restauração para recuperação de desastre. Não executar scripts de alteração de `pg_hba.conf`, Caddy, serviços ou deploy sem backup e revisão do estado real da VM.

## 7. Ordem recomendada para corrigir

1. **Rotacionar/remover o segredo versionado** e bloquear o uso de `trust` no PostgreSQL.
2. **Implementar e homologar `EXECUTAVEL_API_PROSPECTS`** sem expor o endpoint; definir destino e chaves idempotentes.
3. **Corrigir texto corrompido e health**; separar a consulta de configurações dos efeitos de seed/status.
4. **Resolver campanhas agendadas**: implementar scheduler ou alterar o rótulo/comportamento para envio manual.
5. **Alinhar os três testes falhos com regras aprovadas** e executar a suíte completa do CRM e do Radar.
6. **Unificar o artefato de deploy**, confirmar build ID/hash em produção, validar migrações, webhook e Evolution com um número de homologação.
7. **Definir integração Base44 e propriedade dos dados** antes de qualquer sincronização bidirecional.
8. **Reduzir o bundle inicial**, melhorar observabilidade e testar backup/restauração.

## 8. Limites deste relatório

O relatório descreve o código disponível e as verificações locais listadas acima. Não é uma certificação da VM, do banco de produção, do endpoint de planilha, da conta Base44 ou da conectividade de cada WhatsApp. O valor da variável `EXECUTAVEL_API_PROSPECTS` e os demais segredos do ambiente não foram reproduzidos. Para declarar a integração de prospects pronta, falta executar uma homologação controlada do endpoint até a criação idempotente do prospect na base escolhida, incluindo logs, rejeições, repetição e conferência na tela.
