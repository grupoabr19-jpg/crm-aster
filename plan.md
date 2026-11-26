# Plano de implementação — CRM Grupo ABR (primeira fatia)

## Escopo aprovado

Implementar a primeira fatia navegável pedida no briefing: autenticação de demonstração baseada no login real Manus OAuth do starter; clientes com fixtures explicitamente fictícias; Kanban comercial com etapas configuráveis de demonstração; simulação de roteamento por município/UF, segmento e função; e um cenário fictício de venda com pedido e primeira NF. Esta entrega cobre o protótipo da Etapa 0 e uma fatia inicial da Etapa 1, não o CRM final.

Não conectar Aster, WhatsApp, IA, planilhas ou PocketBase nesta fase. O usuário escolheu PocketBase em uma VM como arquitetura pretendida; como não foi selecionada/fornecida uma VM nem endpoint, o aplicativo mostrará os dados em memória e informará que não há persistência externa. O PocketBase usa SQLite embutido e deverá ser integrado depois como serviço externo, sem confundi-lo com PostgreSQL. O MySQL gerenciado provisionado na inicialização do starter ficará sem uso; não apagar nem executar migrações nele.

## Abordagem de implementação

- Preservar o projeto React + TypeScript + Tailwind e o servidor Express/tRPC do starter, bem como a autenticação real Manus OAuth existente. Nunca inventar usuário autenticado nem desativar autorização em Preview.
- Criar uma interface responsiva de CRM para operação desktop e celular, com navegação entre Início, Clientes, Kanban e Simulador de roteamento. Usar o modelo cromático oficial ABR (`#253575` e `#F18800`), linguagem PT-BR, status com texto além de cor, e estados claros de demonstração.
- Isolar tipos, fixtures e regra pura de simulação em módulo CRM independente. Rotas de exemplo são explicitamente fictícias; resolver cidade+UF, segmento e função, e retornar revisão humana para campos insuficientes ou mais de um responsável elegível.
- Manter interações locais de demonstração (busca, abertura de ficha, mudança manual de etapa, simular roteamento e reproduzir cenário pedido/NF) em estado de página. Qualquer evento simulado aparece como demonstração, sem afirmar envio, faturamento, gravação no ERP ou conexão com fornecedor em produção.
- O fluxo fictício deve mostrar oportunidade ganha por pedido, correspondência pendente/confirmada conforme o fixture, primeira NF e abertura de recorrência/pós-venda uma única vez como narrativa de cenário. Não se trata de movimento persistido no Aster.
- Manter arquitetura futura substituível: um contrato de repositório separa fixtures da interface para permitir adaptador PocketBase quando endpoint e política de acesso da VM forem definidos; nenhuma URL ou credencial fictícia será usada como se estivesse conectada.

## Estrutura do projeto

- `client/src/pages/Home.tsx`: tela CRM, navegação, login/logged-out state, busca, Kanban e painéis de simulação.
- `client/src/components/`: componentes reutilizáveis existentes do starter; criar componentes CRM locais quando isso melhorar legibilidade, sem editar biblioteca gerada desnecessariamente.
- `client/src/lib/crm/`: tipos, fixtures marcados como dados demo e serviço puro de roteamento/fluxo de demonstração.
- `client/src/index.css`: tokens ABR e estilos responsivos e acessíveis.
- `client/src/App.tsx`: rotas da fatia, mantendo fallback atual.
- `client/public/manus-routes.json`: manifesto sincronizado com as rotas realmente implementadas e servido a partir da raiz Vite `client/`.
- `plan.md` e `TODO.md`: escopo, decisões e itens verificáveis desta entrega.

## Direção de design

Seguir diretamente a referência do usuário: interface profissional, leve, contraste legível, Azul ABR `#253575` e Laranja `#F18800`, prioridade desktop com adaptação para celular. Movimento visual de console operacional editorial: navegação lateral estável, barra superior de contexto, superfícies claras e tabelas/cartões com hierarquia tipográfica forte, sem grades ornamentais densas. Princípios: clareza antes da densidade; estado e autoria explícitos; ações demonstrativas claramente separadas da operação real; teclado e toque equivalentes. Assinaturas: marca/indicador de seção em azul ABR e detalhe laranja para foco/próxima ação; chips de status com rótulo e forma, nunca apenas cor. Interações imediatas e discretas (transições curtas de 150–200 ms, sem animação que esconda mudança de estado). Tipografia: sans-serif de sistema, título compacto e legível, números tabulares para indicadores. Voz: direta e operacional (“Simular roteamento”, “Dados fictícios — não conectados à produção”). Wordmark textual “ABR | CRM” com monograma simples em bloco azul, sem inventar marca gráfica oficial. Essência: “a operação comercial do Grupo ABR, do primeiro contato à recorrência”; personalidade: clara, confiável, prática.

## Limites e dependências

A tela de login utiliza Manus OAuth real e requer sessão configurada; o cenário fictício não é uma credencial de demonstração. Fixtures não representam carteira ou rotas reais do Grupo ABR. A conexão PocketBase depende de escolha da VM, endpoint HTTPS, regras de acesso, backups e credencial de serviço fornecida por canal seguro; até isso existir, não prometer persistência multiusuário. Nenhuma integração Aster, WhatsApp ou IA é homologada por esta entrega. O envio ao GitHub permanece pendente até o usuário indicar o repositório. O checkpoint WebDev será separado de qualquer publicação pública.
