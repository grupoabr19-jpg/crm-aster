# Arquitetura integrada do CRM, Radar Comercial, Painel TV e esteira Kanban

**Data do levantamento:** 11 de dezembro de 2026
**Escopo:** CRM principal, Radar Comercial incorporado, Radar Comercial independente, Painel Comercial TV, integrações existentes e arquitetura recomendada.

## 1. Resumo executivo

O repositório contém quatro superfícies relacionadas, mas não é ainda um único sistema operacional:

1. **CRM principal:** aplicação React/Vite, Express/tRPC, PostgreSQL, autenticação local, WhatsApp via Evolution API, funil comercial, atendimento, pedidos, automações, IA e relatórios.
2. **Radar Comercial incorporado ao CRM:** interface em iframe alimentada pelas APIs do CRM; atende mapa, clientes, territórios, rotas, visitas e prospecção.
3. **Radar Comercial independente:** aplicação Express própria, banco próprio, login próprio e processos de importação, CNAE, prospecção e rotas.
4. **Painel Comercial TV:** aplicação própria que processa planilhas no navegador e mantém dados no IndexedDB; é um painel de gestão visual, não uma fonte operacional compartilhada.

O maior ganho possível não é criar mais telas, mas **unificar o ciclo de vida do cliente em uma única identidade operacional**. A recomendação é manter o CRM principal como sistema de registro de relacionamento e jornada, usar o Radar como módulo de inteligência e planejamento de território, usar o Painel TV apenas como camada de leitura gerencial e integrar ERP, financeiro, logística e atendimento por contratos de eventos e APIs.

O ponto de partida já possui uma base forte:

- cadastro de clientes;
- conversas e mensagens de WhatsApp;
- oportunidades e etapas;
- rotas, visitas e territórios;
- pedidos rascunhos;
- faturamento importado;
- metas e indicadores;
- atendimento com SLA;
- automações, bots e IA com controles;
- auditoria parcial;
- importação por lotes;
- PostgreSQL e infraestrutura para deploy em VM.

Os principais bloqueios para uma operação integrada são:

- existem dois bancos/modelos de Radar;
- o Painel TV não compartilha dados com o CRM;
- o ERP comercial/Aster ainda não possui integração homologada;
- catálogo, preço, estoque, crédito e disponibilidade não estão conectados;
- o fluxo de pedido não possui aceite oficial do ERP;
- a integração de prospects indicada por variável externa não está conectada ao fluxo de runtime; existe apenas um script separado de importação de workbook;
- existem lacunas de autorização, observabilidade e reconciliação entre sistemas;
- o status de pedido, faturamento, expedição e entrega precisa ser evento oficial, não apenas edição manual.

## 2. Visão do sistema atual

```text
Usuário
  |
  +-- CRM principal
  |     +-- React/Vite
  |     +-- Express/tRPC
  |     +-- PostgreSQL
  |     +-- Evolution API / WhatsApp
  |     +-- IA, bots e automações
  |     +-- importação de planilhas
  |     +-- Radar incorporado em iframe
  |
  +-- Radar Comercial independente
  |     +-- Express/REST
  |     +-- PostgreSQL próprio
  |     +-- Google Sheets
  |     +-- BrasilAPI
  |     +-- CNAE / prospects / rotas
  |
  +-- Painel Comercial TV
        +-- React/Vite
        +-- IndexedDB local
        +-- planilhas importadas
        +-- Looker Studio opcional

Integrações externas atuais ou previstas:
  Evolution API -> mensagens, contatos e webhooks
  Provedores de IA -> classificação e respostas assistidas
  BrasilAPI -> CEP/CNPJ
  Google Sheets -> dados comerciais e territórios
  ERP Aster -> ainda não homologado
  Financeiro / logística -> ainda não integrados
```

### 2.1 Arquitetura atual, comprovada no código

A arquitetura atual não é uma plataforma única. Ela é composta por aplicações diferentes, com ciclos de implantação, autenticação e persistência separados.

```text
Navegador
  |
  +-- CRM principal
  |     +-- React 19 + Vite + TypeScript
  |     +-- Express 4 + tRPC
  |     +-- PostgreSQL acessado por pg e Drizzle
  |     +-- autenticação local por e-mail/senha
  |     +-- cookie assinado com SESSION_SECRET
  |     +-- Evolution API para WhatsApp
  |     +-- provedores de IA configurados pelo administrador
  |     +-- jobs internos no mesmo processo Node
  |     +-- Radar incorporado como iframe
  |
  +-- Radar Comercial independente
  |     +-- Express 5 + REST
  |     +-- PostgreSQL próprio/configuração própria
  |     +-- autenticação administrativa própria
  |     +-- importação, CNAE, prospecção e rotas
  |
  +-- Painel Comercial TV
        +-- React 19 + Vite + TypeScript
        +-- IndexedDB local do navegador
        +-- planilhas processadas no navegador
        +-- autenticação Manus opcional e separada
```

#### Aplicação e execução

- frontend do CRM: React, Vite e TypeScript;
- backend do CRM: Node.js 22, Express e tRPC;
- banco operacional: PostgreSQL;
- acesso ao banco: `pg` com SQL direto e Drizzle em partes do projeto;
- autenticação: senha com `scrypt`, sessão assinada por HMAC e cookie;
- autorização: papéis `admin`, `supervisor` e `operator`, com verificações adicionais por responsável/departamento;
- servidor: VM Linux com systemd;
- build: Vite para o frontend e esbuild para o backend;
- artefato atual: `dist/index.js` no build padrão;
- artefato histórico do serviço de produção: `index.cjs`, usado pelo unit file atual;
- proxy e TLS: infraestrutura externa da VM/reverse proxy;
- filas: não existe uma fila externa dedicada; jobs são executados no processo ou por scripts/systemd;
- mídia: armazenamento atual misturado entre banco, APIs externas e arquivos locais conforme o fluxo.

#### Infraestrutura atual

| Componente | Estado atual |
|---|---|
| Aplicação | VM Linux, Node.js 22, systemd |
| Frontend | build estático servido pelo Express |
| Banco | PostgreSQL na VM ou infraestrutura configurada por `DATABASE_URL` |
| Cache/fila | Redis mencionado no unit file, mas não há uso operacional consolidado no código principal |
| WhatsApp | Evolution API externa com webhook |
| IA | APIs externas configuradas por credenciais |
| Arquivos | armazenamento local/objeto conforme a funcionalidade; não existe uma política única |
| Backup | script PostgreSQL e timer systemd |
| Homologação | serviço systemd separado, porta 3100 |
| Deploy | scripts históricos, ZIPs e releases na pasta `deploy/` |
| Observabilidade | logs de aplicação e health check; sem APM/tracing distribuído consolidado |
| Painel TV | hospedagem separada e dados locais no IndexedDB |
| Radar independente | aplicação separada, banco próprio e deploy próprio |

#### Pontos críticos da arquitetura atual

- o CRM e o Radar independente possuem bancos e modelos diferentes;
- o Radar incorporado é uma interface derivada em iframe, não um módulo nativo;
- o Painel TV não usa o banco do CRM;
- o backend executa tarefas periódicas dentro do processo principal;
- não há fila durável para integrações e retentativas;
- não há rastreamento distribuído por correlation ID em todo o fluxo;
- os artefatos de produção precisam ser padronizados;
- a autenticação local precisa ser substituída ou federada para usar Microsoft Entra;
- o ERP Aster ainda não possui contrato comercial homologado;
- o estado de pedido, faturamento e entrega não deve depender apenas de edição manual.

### 2.2 Arquitetura de referência para Base44 + Microsoft 365

“Microsoft 360” não é o nome de um produto de servidor. O conjunto aplicável é **Microsoft 365**, com:

- **Microsoft Entra ID:** identidade, login único, grupos e autorização;
- **Microsoft Graph:** acesso programático a usuários, Exchange/Outlook, Teams, SharePoint, OneDrive, Planner e outros serviços;
- **SharePoint/OneDrive:** documentos e arquivos;
- **Exchange/Outlook:** e-mail;
- **Teams:** colaboração e notificações;
- **Power Automate:** automações e integrações de baixo código;
- **Azure:** recursos de infraestrutura, quando houver necessidade de banco, rede privada, Key Vault, monitoramento ou serviços adicionais.

Base44 deve ser entendido como a plataforma de aplicação/backend, não como substituto do Microsoft 365. A arquitetura recomendada é:

```text
Usuários
  |
  +-- Microsoft Entra ID
  |     +-- login único
  |     +-- grupos e papéis
  |     +-- MFA e Conditional Access
  |
  +-- Base44
        +-- frontend React
        +-- backend functions
        +-- autenticação integrada/federada
        +-- entidades e dados operacionais
        +-- workflows
        +-- agentes de IA
        +-- hosting HTTPS
        |
        +-- Microsoft Graph
        |     +-- usuários e grupos
        |     +-- Outlook/Exchange
        |     +-- Teams
        |     +-- SharePoint
        |     +-- OneDrive
        |
        +-- ERP Aster
        +-- Evolution API / WhatsApp
        +-- serviços de IA
        +-- Power Automate, quando necessário
        |
        +-- observabilidade e auditoria
```

Base44 pode fornecer uma camada de aplicação gerenciada, autenticação, dados, funções backend, integrações e hosting. O Microsoft 365 fornece identidade corporativa e produtividade. A migração deve preservar o domínio operacional do CRM e não transformar documentos ou e-mails em banco de dados operacional.

## 3. O que cada sistema faz

### 3.1 CRM principal

#### Responsabilidade

É o núcleo operacional do relacionamento comercial. Deve concentrar cadastro de cliente, contato, oportunidade, atendimento, atividades, proposta, pedido, histórico e responsabilidade.

#### Capacidades implementadas

- autenticação local por e-mail/senha;
- usuários, papéis, departamentos e membros;
- cadastro e busca de clientes;
- conversas de WhatsApp;
- mensagens, mídia, notas, etiquetas e histórico;
- fila própria, fila de equipe e fila de contatos;
- prioridade, SLA, transferência, retorno e encerramento;
- funil comercial com etapas configuráveis;
- oportunidade vinculada a cliente e conversa;
- criação de rascunhos de pedido;
- pedidos, notas fiscais, envio e entrega em modelo básico;
- campanhas e follow-ups;
- visitas, rotas e territórios;
- dashboard gerencial;
- relatórios por vendedor, departamento, produto, cliente e CNAE;
- metas comerciais;
- agentes de IA, bots e automações;
- pesquisa NPS e confirmação de entrega;
- importação administrada de planilhas;
- auditoria de mutações e decisões relevantes.

#### O que resolve

- elimina a dependência de registros dispersos para atendimento;
- oferece contexto do cliente ao atendente;
- organiza a fila e define responsabilidade;
- transforma conversa em oportunidade;
- registra próxima ação e valor previsto;
- permite acompanhar conversão e produtividade;
- dá visibilidade de SLA e pendências;
- registra visitas e resultados comerciais;
- cria uma trilha única de interação;
- permite gerar relatórios a partir de dados persistidos.

#### Como melhora a efetividade comercial

- reduz perda de contatos por falta de acompanhamento;
- aumenta velocidade de resposta;
- evita múltiplos atendentes entrando na mesma conversa;
- melhora o handoff entre comercial, atendimento e pós-venda;
- permite priorizar oportunidades com maior valor ou urgência;
- facilita cobrança de próxima ação;
- aumenta a previsibilidade do pipeline;
- dá ao gestor dados de conversão, produtividade e SLA;
- oferece contexto para seguir negociação sem depender da memória do vendedor.

#### Limitações atuais

- o pipeline não representa ainda todo o ciclo de pedido, faturamento e entrega;
- não há catálogo ou estoque oficial;
- não há aprovação comercial formal;
- o pedido não é enviado ao ERP;
- o status de entrega pode ser alterado manualmente;
- a estrutura de etapas é parcialmente fixa por nomes;
- algumas regras de autorização precisam ser revisadas em toda a API;
- o CRM usa SQL direto e Drizzle em camadas diferentes;
- o modelo de dados ainda contém tabelas e responsabilidades que precisam ser consolidadas.

### 3.2 Radar Comercial incorporado ao CRM

#### Responsabilidade

É uma camada visual de inteligência geográfica dentro do CRM. Consome o banco do CRM por APIs `/api/radar`.

#### Capacidades implementadas

- visão geral com mapa;
- clientes georreferenciados;
- prospects;
- critérios de priorização;
- territórios comerciais;
- planejamento de rotas;
- paradas e sequência;
- agenda de visita;
- registro de visita;
- localização opcional;
- foto opcional;
- segmentos e CNAE;
- consultas de CEP/CNPJ;
- ligação de rota a oportunidade;
- saída para Waze;
- compartilhamento de rota.

#### O que resolve

- transforma uma carteira extensa em áreas de atuação;
- ajuda a priorizar clientes e prospects por localização;
- reduz deslocamentos desnecessários;
- aproxima o vendedor do cliente correto;
- registra visita e resultado;
- conecta visita à oportunidade;
- permite identificar áreas sem cobertura;
- ajuda a descobrir segmentos semelhantes;
- oferece uma visão geográfica do potencial comercial.

#### Como melhora a efetividade comercial

- aumenta o número de visitas úteis por dia;
- reduz tempo e custo de deslocamento;
- melhora a cobertura territorial;
- melhora o preparo da visita;
- permite criar lead diretamente da rota;
- evita visitas sem próxima ação;
- facilita a gestão de vendedores por região;
- melhora a qualidade da prospecção baseada em CNAE e segmento;
- cria rastreabilidade entre visita, oportunidade e venda.

#### Limitações atuais

- o iframe mantém uma implementação visual separada;
- o mapa utiliza aproximações geográficas e não malha viária real;
- a distância/rota não substitui cálculo de tráfego ou tempo real;
- a qualidade depende de endereço, CEP e coordenadas;
- o Radar não é o sistema mestre de clientes;
- há duplicidade de conceitos com o Radar independente;
- o planejamento de rota não contém ainda capacidade de carga, janela de atendimento ou restrição logística;
- os dados de prospecção podem não estar reconciliados com o CRM.

### 3.3 Radar Comercial independente

#### Responsabilidade

É uma aplicação separada de inteligência comercial com seu próprio servidor, banco e autenticação.

#### Capacidades implementadas

- login administrativo próprio;
- clientes ERP importados;
- importação de planilhas;
- auditoria de lotes;
- sincronização de Google Sheets;
- prospects;
- CNAE;
- curadoria de segmentos;
- descoberta de empresas;
- regiões e municípios;
- rotas;
- visitas;
- localização e foto;
- consulta de CEP/CNPJ;
- geração de links de navegação.

#### O que resolve

- permite executar uma operação de prospecção independente;
- fornece uma base histórica de clientes;
- oferece importação e auditoria de dados;
- facilita descoberta geográfica;
- mantém uma camada de enriquecimento por CNAE;
- permite trabalhar com territórios e rotas.

#### Como melhora a efetividade comercial

- amplia a geração de leads;
- melhora a segmentação;
- orienta o vendedor por área;
- aumenta a eficiência da prospecção;
- permite identificar clientes semelhantes;
- oferece dados adicionais para priorização;
- ajuda a manter foco em regiões cobertas.

#### Limitações atuais

- usa banco e esquema próprios;
- não é a fonte única de verdade;
- tem autenticação diferente do CRM;
- pode haver duplicidade de clientes e prospects;
- o fluxo de descoberta depende de processos externos;
- existe um script separado para importar a aba `Prospecção Comercial`, mas ele não está conectado ao fluxo automático do servidor;
- a variável externa indicada para prospects não é usada pelo código;
- o modelo de dados independente precisa ser migrado ou conectado ao CRM;
- há risco de duas versões da mesma informação divergirem.

### 3.4 Painel Comercial TV

#### Responsabilidade

É uma camada de visualização gerencial para TV ou tela de gestão. Não deve ser usado como banco operacional.

#### Capacidades implementadas

- telas rotativas;
- faturamento;
- peso;
- metas;
- canais;
- rankings;
- visitas;
- NPS;
- cotações;
- margem;
- carteira inativa;
- reativação;
- comparação anual;
- modo claro/escuro;
- tela cheia;
- pausa automática;
- links opcionais do Looker Studio;
- importação em Web Worker;
- persistência no IndexedDB local.

#### O que resolve

- torna indicadores visíveis para a equipe;
- mantém a gestão próxima da operação;
- mostra resultado por canal e vendedor;
- ajuda a acompanhar meta;
- aumenta transparência;
- facilita reunião diária;
- permite incorporar relatórios externos.

#### Como melhora a efetividade comercial

- cria ritmo de acompanhamento;
- reforça metas;
- mostra rapidamente desvios;
- facilita cobrança de resultados;
- melhora alinhamento entre vendedores e gestão;
- traz indicadores de visitas e NPS para o ambiente operacional;
- oferece uma experiência adequada para TV.

#### Limitações atuais

- os dados são locais ao navegador;
- uma TV não sincroniza automaticamente com outra;
- limpar o navegador apaga os dados;
- não existe um modelo de consolidação mensal compartilhado;
- não há operação de escrita;
- não oferece drill-down para o registro origem;
- os dados podem ficar desatualizados;
- não deve ser considerado fonte oficial de faturamento;
- o painel não substitui o dashboard gerencial do CRM.

## 4. O que cada módulo melhora no departamento comercial

| Módulo | Problema resolvido | Ganho direto | Indicador associado |
|---|---|---|---|
| Atendimento/WhatsApp | Contato perdido, resposta lenta, ausência de contexto | Menor tempo de resposta e maior taxa de resolução | SLA, tempo da primeira resposta, tempo de resolução |
| Funil comercial | Oportunidades sem dono ou próxima ação | Maior previsibilidade e conversão | Lead → qualificado → cotação → ganho |
| Radar | Carteira sem priorização geográfica | Mais visitas úteis e menor deslocamento | Visitas por dia, km por visita, cobertura territorial |
| Prospecção/CNAE | Descoberta manual e pouca segmentação | Mais leads qualificados | Leads novos, taxa de qualificação, custo por lead |
| Visitas | Registro informal e sem resultado | Melhor acompanhamento de campo | Visita concluída, resultado, próxima ação |
| Pedidos | Informações espalhadas e retrabalho | Menor erro e mais velocidade de emissão | Tempo de cotação → pedido, erro de pedido |
| Faturamento | Informação tardia e inconsistente | Gestão real de resultado | Receita, peso, ticket, margem |
| Entrega | Falta de visibilidade pós-venda | Menor atraso e melhor experiência | Prazo, OTIF, confirmação de entrega |
| Pós-venda/NPS | Cliente abandonado após entrega | Recompra e retenção | NPS, recorrência, churn |
| IA/bots | Tarefas repetitivas e triagem lenta | Mais disponibilidade e consistência | Tempo de triagem, resolução por bot, escalações |
| Dashboard | Decisões baseadas em percepção | Gestão orientada por dados | Meta, conversão, produtividade, SLA |
| Painel TV | Indicadores invisíveis para a equipe | Disciplina e alinhamento diário | Atingimento de meta e ação corretiva |

## 5. Modelo recomendado: CRM como sistema de registro

A arquitetura recomendada deve escolher uma fonte oficial para cada entidade:

| Entidade | Fonte oficial recomendada | Consumidores |
|---|---|---|
| Cliente/conta | CRM | Comercial, atendimento, financeiro, logística, pós-venda |
| Contato/pessoa | CRM | Atendimento e comercial |
| Lead/prospect | CRM/Radar | Comercial |
| Território/região | CRM | Radar e comercial |
| Oportunidade | CRM | Comercial e gestão |
| Cotação | CRM | Comercial, financeiro e ERP |
| Pedido | ERP Aster após homologação | CRM, financeiro, logística |
| Produto/preço | ERP ou catálogo oficial | CRM e vendas |
| Estoque | ERP | Comercial e logística |
| Crédito | Financeiro/ERP | Comercial |
| Nota fiscal | ERP/Financeiro | CRM e painel |
| Expedição | Logística/ERP | CRM e cliente |
| Entrega | Logística/ERP | CRM e pós-venda |
| Recebimento | Financeiro | CRM e gestão |
| NPS/pós-venda | CRM | Comercial e atendimento |
| Indicadores | Data warehouse ou consultas consolidadas | Dashboard e painel TV |

O CRM deve manter IDs externos de cada sistema. O ID interno do CRM não deve ser enviado como identificador de negócio ao ERP. Cada integração deve registrar:

- ID externo;
- tipo de entidade;
- operação;
- payload recebido;
- resultado;
- tentativa;
- timestamp;
- correlation ID;
- status de reconciliação.

## 6. Esteira Kanban completa da jornada do cliente

O Kanban recomendado não deve ser apenas uma lista de vendas. Deve representar o estado real da jornada, desde a entrada do lead até a entrega e a recompra.

### 6.1 Princípio de desenho

- uma oportunidade tem um único estado operacional ativo;
- cada transição exige critérios mínimos;
- todos os eventos são auditáveis;
- o responsável e a próxima ação são obrigatórios;
- o usuário não pode avançar sem dados necessários;
- os departamentos veem somente o que precisam;
- o CRM é o orquestrador, mas o ERP é autoritativo para pedido, faturamento e entrega;
- cada etapa possui SLA, fila e responsável.

### 6.2 Fluxos por departamento

#### Comercial

1. **Lead recebido**
2. **Triagem**
3. **Contato iniciado**
4. **Qualificado**
5. **Descoberta**
6. **Proposta/Cotação**
7. **Negociação**
8. **Aprovação interna**
9. **Pedido enviado**
10. **Pedido aceito**

#### Financeiro

1. **Análise de crédito**
2. **Aprovado**
3. **Reprovado / exceção**
4. **Faturamento liberado**
5. **Nota fiscal emitida**
6. **Cobrança**
7. **Pago**

#### Logística/Expedição

1. **Pedido liberado**
2. **Separação**
3. **Conferência**
4. **Expedido**
5. **Em transporte**
6. **Entregue**
7. **Entrega com ocorrência**

#### Pós-venda

1. **Entrega confirmada**
2. **NPS enviado**
3. **Resposta registrada**
4. **Reclamação/SAC**
5. **Resolução**
6. **Recompra**
7. **Encerrado**

### 6.3 Kanban unificado recomendado

| Ordem | Coluna | Departamento dono | Entrada | Saída | Critério obrigatório |
|---|---|---|---|---|---|
| 1 | Lead recebido | Marketing/Comercial | Formulário, WhatsApp, importação, Radar, indicação | Triagem | Origem, contato, cidade/UF |
| 2 | Triagem | Comercial | Lead recebido | Qualificado ou descartado | Segmento, potencial, duplicidade |
| 3 | Contato iniciado | Comercial | Triagem | Qualificado ou nurturing | Responsável, primeira tentativa |
| 4 | Qualificado | Comercial | Contato iniciado | Descoberta | Necessidade, prazo, orçamento, autoridade |
| 5 | Descoberta | Comercial | Qualificado | Cotação ou nurture | Necessidade, produto, volume, criticidade |
| 6 | Cotação preparada | Comercial | Descoberta | Aprovação ou negociação | Itens, preço, prazo, validade |
| 7 | Negociação | Comercial | Cotação enviada | Aprovação ou perda | Próxima ação, prazo e responsável |
| 8 | Aprovação comercial | Comercial/Gestão | Negociação | Pedido enviado ou devolução | Margem, desconto, condições |
| 9 | Análise de crédito | Financeiro | Aprovação comercial | Crédito aprovado/reprovado | Cliente, limite, risco, prazo |
| 10 | Pedido enviado ao ERP | Comercial | Crédito aprovado | Pedido aceito ou rejeitado | Idempotência, payload validado |
| 11 | Pedido aceito | ERP/Comercial | Retorno oficial do ERP | Faturamento liberado | Número externo e status oficial |
| 12 | Faturamento | Financeiro/ERP | Pedido aceito | NF emitida | Nota fiscal e valor |
| 13 | Separação | Logística | Pedido liberado | Conferido | Itens, lote, unidade |
| 14 | Expedição | Logística | Separado | Em trânsito | Transportadora, rastreio |
| 15 | Em trânsito | Logística | Expedido | Entregue ou ocorrência | Previsão e rastreio |
| 16 | Entregue | Logística | Confirmação oficial | Pós-venda | Data, assinatura/comprovante |
| 17 | Pós-venda/NPS | Pós-venda | Entrega confirmada | Recompra/SAC/encerrado | Pesquisa e SLA |
| 18 | Recompra | Comercial | Pós-venda | Nova oportunidade | Interesse e próxima ação |
| 19 | Encerrado | Gestão | Entrega concluída ou perda | — | Motivo e fechamento |

### 6.4 Estados especiais

Estados especiais devem ficar separados do fluxo principal:

- **Nurturing:** sem urgência imediata, com data de retorno.
- **Aguardando cliente:** prazo definido e responsável.
- **Aguardando financeiro:** bloqueio técnico ou comercial.
- **Aguardando ERP:** integração pendente ou ambígua.
- **Rejeitado pelo ERP:** erro técnico ou regra de negócio.
- **Entrega com ocorrência:** dano, falta, divergência ou atraso.
- **Perdido:** motivo obrigatório.
- **Cancelado:** origem, autorização e impacto financeiro.
- **Reativação:** cliente inativo com oportunidade nova.

### 6.5 Dados mínimos de um card

Cada card deve conter:

- ID interno e ID externo;
- cliente;
- contato principal;
- origem;
- canal;
- responsável;
- departamento;
- etapa;
- status técnico;
- valor previsto;
- valor confirmado;
- margem;
- prioridade;
- próxima ação;
- prazo da próxima ação;
- SLA;
- território;
- vendedor territorial;
- pedido;
- nota fiscal;
- entrega;
- motivo de perda;
- última interação;
- última atualização;
- data de criação;
- histórico de transições.

### 6.6 Regras de transição

Exemplos:

- Lead → Qualificado exige telefone/e-mail válido ou canal autorizado e necessidade registrada.
- Qualificado → Cotação exige oportunidade, cliente, necessidade e responsável.
- Cotação → Aprovação exige itens, total, validade e condições.
- Aprovação → Pedido exige crédito aprovado ou exceção autorizada.
- Pedido → Aceito exige retorno oficial do ERP e idempotência.
- Aceito → Faturado exige NF oficial.
- Faturado → Expedido exige documento de expedição.
- Expedido → Entregue exige confirmação oficial ou comprovante.
- Entregue → Encerrado exige NPS ou justificativa de não envio.
- Qualquer perda exige motivo padronizado.

### 6.7 SLA recomendado

| Evento | SLA sugerido | Escalonamento |
|---|---|---|
| Lead novo | 15 minutos úteis | Supervisor comercial |
| Primeira resposta | 30 minutos úteis | Gestor do departamento |
| Qualificação | 1 dia útil | Supervisor |
| Cotação | 1 dia útil | Comercial/Gestão |
| Aprovação comercial | 4 horas úteis | Direção comercial |
| Crédito | 1 dia útil | Financeiro |
| Pedido ao ERP | 15 minutos | TI/Integrações |
| Aceite do ERP | 30 minutos | TI/Comercial |
| Separação | Conforme promessa | Logística |
| Expedição | Conforme janela | Logística |
| Entrega | Conforme rota | Logística |
| NPS | 24 horas após entrega | Pós-venda |
| Reclamação | 4 horas úteis | SAC |

Os SLAs devem ser configuráveis por canal, segmento e tipo de cliente.

## 7. Jornada detalhada do cliente

### 7.1 Entrada do lead

Fontes:

- WhatsApp;
- formulário;
- indicação;
- evento;
- Radar;
- importação;
- prospecção por CNAE;
- equipe comercial;
- reativação;
- portal;
- integração externa.

O sistema deve:

1. normalizar telefone, e-mail e documento;
2. verificar duplicidade;
3. vincular ao cliente existente ou criar prospect;
4. identificar território;
5. atribuir vendedor;
6. criar atividade;
7. disparar SLA;
8. registrar origem;
9. enviar confirmação ao cliente;
10. criar card.

### 7.2 Qualificação

Informações necessárias:

- necessidade;
- produto;
- volume;
- frequência;
- prazo;
- local de entrega;
- orçamento;
- autoridade decisória;
- concorrência;
- risco;
- potencial.

O card pode ser aprovado, colocado em nurturing ou perdido.

### 7.3 Visita e descoberta

O Radar ajuda a:

- planejar rota;
- selecionar clientes;
- ordenar paradas;
- chegar ao local;
- registrar presença;
- registrar foto;
- registrar resultado;
- registrar próxima ação;
- criar oportunidade;
- anexar observações.

Uma visita sem resultado ou próxima ação deve ficar como pendência.

### 7.4 Cotação

A cotação deve usar:

- catálogo oficial;
- preço vigente;
- descontos autorizados;
- unidade de venda;
- fator de conversão;
- peso;
- prazo;
- validade;
- impostos e condições;
- endereço de entrega;
- modalidade de entrega ou retirada.

O CRM deve preservar a versão da cotação e não permitir que o vendedor altere preço sem autorização.

### 7.5 Aprovação e pedido

Antes do envio:

- validar cliente;
- validar crédito;
- validar margem;
- validar estoque;
- validar endereço;
- validar produto;
- validar unidade;
- validar preço;
- validar limite de desconto;
- gerar referência idempotente;
- registrar payload;
- enviar ao ERP.

Após o envio:

- aguardar confirmação;
- reconciliar resposta;
- registrar número externo;
- atualizar estado;
- notificar cliente;
- movimentar o card.

### 7.6 Faturamento

O ERP/financeiro é a fonte da nota fiscal:

- número;
- chave;
- data;
- valor;
- impostos;
- itens;
- status;
- cancelamento;
- devolução.

O CRM recebe o evento e registra no histórico.

### 7.7 Expedição e entrega

O sistema deve registrar:

- reserva;
- separação;
- conferência;
- transportadora;
- rastreio;
- data prevista;
- saída;
- ocorrência;
- entrega;
- assinatura/comprovante;
- devolução.

O cliente deve receber comunicação automática nas mudanças relevantes.

### 7.8 Pós-venda

Após a entrega:

- confirmar recebimento;
- enviar NPS;
- registrar satisfação;
- identificar reclamação;
- abrir SAC;
- registrar solução;
- identificar oportunidade de recompra;
- criar atividade futura;
- encerrar o ciclo.

## 8. Arquitetura técnica recomendada

### 8.1 Componentes

```text
Web / Mobile / TV
  |
  +-- API Gateway / BFF
          |
          +-- IAM / autenticação
          +-- CRM / jornadas
          +-- Atendimento
          +-- Comercial / pipeline
          +-- Radar / território
          +-- Pedidos / integração ERP
          +-- Financeiro / cobrança
          +-- Logística / entrega
          +-- Pós-venda
          +-- Relatórios
          |
          +-- Event Bus / filas
          |
          +-- PostgreSQL operacional
          +-- Redis/cache
          +-- Object Storage
          +-- Data Warehouse
          +-- Observabilidade
```

### 8.2 Aplicações

#### CRM web

- React/TypeScript;
- componentes reutilizáveis;
- autenticação por cookie seguro;
- acesso por API;
- autorização por papel, departamento e responsabilidade;
- filas em tempo real;
- Kanban por domínio.

#### API

- Express ou framework equivalente;
- validação de schema;
- autorização centralizada;
- idempotência;
- auditoria;
- rate limiting;
- correlação de requisições;
- versionamento.

#### Workers

- importação;
- sincronização;
- envio de WhatsApp;
- bots;
- IA;
- NPS;
- reativação;
- geocodificação;
- integração ERP;
- reconciliação;
- relatórios.

#### Event bus

Eventos mínimos:

- `lead.created`;
- `lead.qualified`;
- `opportunity.stage_changed`;
- `visit.completed`;
- `quote.created`;
- `quote.sent`;
- `order.submission_requested`;
- `order.accepted`;
- `order.rejected`;
- `invoice.issued`;
- `shipment.created`;
- `delivery.completed`;
- `delivery.failed`;
- `nps.sent`;
- `nps.responded`;
- `customer.reactivated`.

### 8.3 Banco de dados

PostgreSQL deve continuar como banco operacional principal. Estrutura mínima:

- organizations;
- users;
- roles;
- permissions;
- departments;
- team_members;
- contacts;
- contact_identifiers;
- leads;
- opportunities;
- pipeline_definitions;
- pipeline_stages;
- stage_transitions;
- activities;
- conversations;
- messages;
- tasks;
- routes;
- route_stops;
- visits;
- quotes;
- quote_items;
- orders;
- order_items;
- external_references;
- invoices;
- shipments;
- deliveries;
- delivery_events;
- service_cases;
- surveys;
- automation_runs;
- integration_jobs;
- integration_events;
- audit_log;
- import_batches;
- import_errors.

Regras:

- UUID interno;
- identificadores externos únicos por sistema;
- FK para entidades;
- timestamps de criação/atualização;
- soft delete somente quando necessário;
- enums controlados;
- índices para filtros operacionais;
- particionamento futuro para mensagens e eventos;
- constraints para estados válidos;
- transações para mudanças relacionadas.

### 8.4 Idempotência

Toda operação externa deve usar chave idempotente:

- referência CRM;
- origem;
- entidade;
- operação;
- hash do payload.

O mesmo pedido não pode ser enviado duas vezes. O retorno do ERP deve ser reconciliado por número externo ou chave de idempotência.

### 8.5 Integração ERP

Antes da implementação:

- URL e versão;
- ambiente de homologação;
- autenticação;
- escopos;
- catálogo;
- unidades;
- fatores de conversão;
- preço;
- validade;
- estoque;
- reserva;
- crédito;
- criação;
- consulta;
- cancelamento;
- estados;
- webhooks;
- timeout;
- limites;
- respostas ambíguas;
- política de retry;
- reconciliação.

O CRM não deve apresentar sucesso apenas porque recebeu HTTP 2xx. Deve aguardar o estado oficial ou registrar uma operação pendente.

## 9. Infraestrutura necessária

### 9.1 Ambiente mínimo

- VM de aplicação;
- PostgreSQL dedicado;
- Redis;
- armazenamento de objetos;
- proxy reverso;
- TLS;
- DNS;
- firewall;
- backups;
- monitoramento;
- logs centralizados;
- métricas;
- alertas;
- fila de jobs;
- rotina de migração;
- ambiente de homologação.

### 9.2 Separação de ambientes

| Ambiente | Banco | Evolution | ERP | Domínio | Objetivo |
|---|---|---|---|---|---|
| Desenvolvimento | Local/isolado | Instância teste | Mock/homologação | localhost | Desenvolvimento |
| Homologação | Banco exclusivo | Número teste | Homologação | staging | Validação |
| Produção | Banco exclusivo | Instância produção | Produção | domínio oficial | Operação |

Não usar banco ou WhatsApp de produção em testes.

### 9.3 Rede e segurança

- HTTPS obrigatório;
- certificado gerenciado;
- firewall por porta;
- PostgreSQL não exposto à internet;
- Redis protegido;
- segredo em gerenciador;
- RBAC;
- princípio do menor privilégio;
- sessões com expiração;
- cookies HttpOnly/Secure/SameSite;
- CSRF;
- CORS restrito;
- validação de webhook;
- logs sem dados pessoais completos;
- criptografia em trânsito;
- criptografia em repouso;
- backup criptografado;
- retenção definida;
- rota de revogação de credenciais.

### 9.4 Alta disponibilidade

Para o estágio inicial:

- uma VM de aplicação com health check;
- PostgreSQL com backup diário;
- Redis para filas;
- storage externo para mídia;
- deploy atômico;
- rollback;
- monitoramento.

Para crescimento:

- duas réplicas da aplicação;
- load balancer;
- PostgreSQL gerenciado;
- Redis gerenciado;
- filas gerenciadas;
- object storage;
- CDN;
- observabilidade centralizada;
- disaster recovery.

### 9.5 Backup e recuperação

- backup diário completo;
- WAL contínuo ou equivalente;
- retenção diária/semanal/mensal;
- cópia fora da VM;
- teste de restauração mensal;
- RPO definido;
- RTO definido;
- teste de recuperação;
- registro de versão e migração;
- backup anterior ao deploy.

### 9.6 Observabilidade

Métricas:

- disponibilidade;
- latência P95;
- taxa de erro;
- fila atrasada;
- jobs falhos;
- webhooks rejeitados;
- integrações ERP;
- mensagens WhatsApp;
- SLA;
- uso de banco;
- conexões;
- espaço em disco;
- memória;
- CPU.

Logs:

- correlation ID;
- usuário;
- ação;
- entidade;
- resultado;
- duração;
- erro sanitizado.

Alertas:

- API indisponível;
- banco indisponível;
- fila parada;
- taxa de erro;
- erro ERP;
- webhook Evolution;
- espaço de disco;
- backup falhou;
- certificado próximo do vencimento;
- SLA crítico.

## 10. Integração dos sistemas separados

### 10.1 Radar independente → CRM

O Radar independente deve deixar de ser uma fonte paralela.

Opções:

1. migrar suas tabelas para o PostgreSQL do CRM;
2. manter o Radar separado, mas sincronizar por API;
3. remover o Radar independente após migração.

Recomendação: migrar o modelo para o CRM e manter o servidor independente apenas como serviço temporário, com API de sincronização.

### 10.2 Painel TV → CRM

O painel deve consumir uma API de indicadores consolidados:

- dados persistidos;
- cálculo centralizado;
- autorização;
- atualização;
- versão dos dados;
- drill-down;
- cache;
- filtros;
- sem escrita local.

O IndexedDB pode permanecer como cache temporário, mas não como fonte oficial.

### 10.3 Radar incorporado → CRM

O iframe deve ser substituído gradualmente por componentes React e APIs tipadas. O objetivo é:

- remover duplicação de código;
- compartilhar autenticação;
- compartilhar cache;
- usar componentes comuns;
- ter URL e navegação próprias;
- melhorar acessibilidade;
- facilitar testes.

## 11. Governança de dados

### 11.1 Identificação

Prioridade de identificação:

1. CNPJ;
2. código externo confiável;
3. telefone normalizado;
4. e-mail;
5. nome + cidade + UF;
6. revisão humana.

Nunca fazer merge automático quando houver conflito.

### 11.2 Qualidade

- campos obrigatórios;
- normalização;
- validação;
- deduplicação;
- histórico de origem;
- revisão;
- rejeição;
- reconciliação;
- métricas de qualidade.

### 11.3 LGPD e segurança

- base legal;
- minimização;
- consentimento quando aplicável;
- retenção;
- exclusão;
- anonimização;
- acesso por necessidade;
- auditoria;
- logs seguros;
- exportação;
- incidentes;
- contratos com fornecedores.

## 12. Métricas de efetividade

### Comercial

- leads recebidos;
- tempo até primeiro contato;
- taxa de qualificação;
- oportunidades abertas;
- valor do pipeline;
- conversão por etapa;
- ticket médio;
- ciclo de venda;
- perda por motivo;
- meta atingida;
- margem;
- rentabilidade.

### Atendimento

- primeira resposta;
- resolução;
- SLA;
- transferências;
- atendimentos por colaborador;
- tempo de espera;
- taxa de abandono;
- satisfação;
- NPS.

### Campo

- visitas planejadas;
- visitas realizadas;
- visitas por dia;
- km por visita;
- custo por visita;
- resultado da visita;
- oportunidade criada;
- conversão pós-visita.

### Pedido e operação

- tempo de cotação;
- tempo de aprovação;
- tempo de envio ao ERP;
- taxa de aceite;
- rejeições;
- tempo de faturamento;
- tempo de separação;
- tempo de expedição;
- OTIF;
- entrega no prazo;
- ocorrências;
- devoluções.

### Pós-venda

- NPS;
- resposta à pesquisa;
- reclamações;
- tempo de resolução;
- recompra;
- recorrência;
- retenção;
- churn.

## 13. Roadmap recomendado

### Fase 0 — Controle e alinhamento

- escolher sistema mestre;
- definir responsáveis;
- documentar processos;
- definir estados;
- definir SLAs;
- definir regras de acesso;
- selecionar ERP oficial;
- fechar contrato de integração.

### Fase 1 — Base única

- consolidar banco;
- migrar Radar independente;
- integrar Painel TV à API;
- unificar clientes;
- unificar territórios;
- unificar prospects;
- corrigir duplicidades;
- aplicar auditoria.

### Fase 2 — Jornada comercial

- ampliar o Kanban;
- implementar transições;
- criar tarefas;
- criar próximas ações;
- configurar SLAs;
- aplicar autorização;
- integrar visitas;
- integrar cotações.

### Fase 3 — Pedido e ERP

- homologar catálogo;
- homologar preço;
- homologar estoque;
- homologar crédito;
- implementar envio idempotente;
- implementar consulta;
- implementar cancelamento;
- implementar webhooks;
- implementar reconciliação.

### Fase 4 — Faturamento e logística

- receber notas fiscais;
- receber expedição;
- receber rastreio;
- receber entrega;
- atualizar cliente;
- comunicar automaticamente;
- tratar ocorrências.

### Fase 5 — Pós-venda

- NPS;
- SAC;
- recompra;
- reativação;
- churn;
- retenção;
- automações.

### Fase 6 — Gestão e escala

- data warehouse;
- indicadores consolidados;
- painel TV;
- alertas;
- capacidade;
- alta disponibilidade;
- disaster recovery;
- otimização de custo.

## 14. Critérios de aceite para o sistema integrado

- nenhum lead fica sem origem, responsável ou próxima ação;
- duplicidades são detectadas antes de criar cliente;
- uma oportunidade possui uma única etapa ativa;
- toda transição é registrada;
- o usuário não pode avançar sem dados obrigatórios;
- pedido externo possui referência idempotente;
- a resposta do ERP é reconciliada;
- faturamento não é informado apenas por edição manual;
- entrega é confirmada por evento oficial;
- o cliente recebe comunicações consistentes;
- o painel TV mostra dados do CRM;
- o Radar usa a mesma base do CRM;
- o sistema suporta auditoria;
- os dados pessoais são protegidos;
- os ambientes são separados;
- backups são restauráveis;
- o sistema possui observabilidade;
- os indicadores podem ser reconciliados com o ERP.

## 15. Migração para Base44 + Microsoft 365

### 15.1 Decisão arquitetural

A migração não deve ser feita como “copiar o servidor para o Base44”. É necessário separar quatro responsabilidades:

1. **Base44:** interface, backend functions, entidades, workflows, autenticação integrada e hosting.
2. **Microsoft Entra ID:** identidade corporativa, MFA, grupos, papéis e SSO.
3. **Microsoft 365:** e-mail, calendário, arquivos, Teams, SharePoint e colaboração.
4. **ERP Aster:** pedidos, estoque, crédito, faturamento e entrega.

O PostgreSQL pode continuar como banco operacional externo quando houver requisitos que o modelo gerenciado do Base44 não atenda, mas a decisão precisa ser tomada antes da migração. A integração deve ser feita por backend, nunca diretamente pelo navegador.

### 15.2 Estratégia recomendada

O caminho recomendado é uma migração em paralelo, não uma troca direta:

1. manter o CRM atual em produção;
2. criar ambiente Base44 isolado;
3. migrar dados com validação;
4. conectar Microsoft Entra;
5. integrar Microsoft Graph;
6. homologar ERP e WhatsApp;
7. executar testes paralelos;
8. migrar usuários e tráfego por etapas;
9. manter rollback;
10. desativar a arquitetura antiga somente após reconciliação.

### 15.3 Identidade e acesso com Microsoft Entra

Implementar:

- registro do aplicativo no Microsoft Entra ID;
- autenticação OIDC/OAuth 2.0;
- SSO com contas Microsoft 365;
- MFA;
- Conditional Access;
- grupos por departamento;
- papéis internos do CRM;
- autorização por responsável e território;
- sessão curta para áreas sensíveis;
- revogação de acesso;
- audit trail de login;
- conta técnica separada para integrações.

O usuário deve ser associado ao registro interno por:

1. e-mail corporativo normalizado;
2. identificador `oid` do Entra;
3. tenant ID;
4. grupos;
5. papel interno.

Não usar apenas o e-mail como identidade permanente, pois o mesmo endereço pode ser alterado ou reutilizado.

### 15.4 Dados no Base44

Modelar entidades e relações com base no domínio atual:

- organizations;
- users;
- departments;
- roles;
- permissions;
- contacts;
- contact_identifiers;
- leads;
- opportunities;
- pipeline_stages;
- activities;
- conversations;
- messages;
- tasks;
- routes;
- visits;
- quotes;
- orders;
- invoices;
- shipments;
- deliveries;
- service_cases;
- surveys;
- integrations;
- audit_events.

Regras:

- manter UUID interno;
- manter IDs externos do ERP, Evolution e Microsoft;
- usar constraints e validações;
- impedir exclusão física quando houver histórico;
- registrar origem e lote;
- proteger dados pessoais;
- definir retenção;
- configurar backup/exportação;
- validar limites, escala e custo da plataforma;
- definir estratégia de recuperação.

Se o volume de mensagens, eventos ou importações exceder os limites do modelo gerenciado, manter o PostgreSQL como armazenamento operacional ou usar uma camada de dados externa. Essa decisão deve ser feita por teste de carga, não por preferência.

### 15.5 Microsoft Graph

Usos recomendados:

| Serviço | Uso no CRM |
|---|---|
| Entra ID | login, grupos, papéis e identidade |
| Outlook/Exchange | envio de e-mail, calendário e notificações |
| Teams | alertas, aprovação e colaboração |
| SharePoint | documentos comerciais, contratos e arquivos |
| OneDrive | arquivos pessoais temporários com controle de acesso |
| Planner | tarefas internas opcionais |
| Excel/Graph | leitura controlada de arquivos, sem substituir o banco |

Não armazenar o cadastro comercial completo em planilhas ou SharePoint. Esses serviços devem guardar documentos e colaboração; o CRM permanece responsável pelo estado operacional.

Permissões de Graph devem ser:

- mínimas;
- aprovadas por administrador;
- separadas por aplicação;
- registradas;
- revisadas periodicamente;
- sem consentimento amplo de usuário quando houver serviço técnico.

### 15.6 Integrações necessárias

#### Evolution API / WhatsApp

- manter o webhook protegido por segredo;
- registrar cada evento;
- aplicar idempotência;
- não chamar a API diretamente pelo navegador;
- manter o vínculo entre usuário, instância e conversa;
- registrar falhas e retentativas;
- separar ambiente de teste e produção.

#### ERP Aster

- homologar autenticação;
- definir catálogo, preço, estoque e crédito;
- definir criação, consulta e cancelamento;
- usar chave idempotente;
- aguardar estado oficial;
- reconciliar pedidos;
- receber webhooks;
- registrar respostas ambíguas;
- testar timeout e retry;
- manter a referência externa no CRM.

#### Power Automate

Usar somente para fluxos que agreguem valor e tenham monitoramento:

- notificações;
- aprovações;
- documentos;
- sincronização simples;
- alertas;
- integrações de baixa criticidade.

Não usar Power Automate como mecanismo principal de transação comercial crítica. O fluxo de pedido, faturamento e entrega deve permanecer no backend do CRM/Base44 com logs e reconciliação.

### 15.7 Migração dos dados

Cada entidade deve seguir o processo:

1. inventário;
2. perfil de qualidade;
3. mapeamento;
4. normalização;
5. deduplicação;
6. carga piloto;
7. validação;
8. reconciliação;
9. carga incremental;
10. corte;
11. rollback.

Regras de correspondência:

- CNPJ primeiro;
- código externo confiável em segundo;
- telefone normalizado;
- e-mail;
- nome + cidade + UF;
- revisão humana quando houver conflito.

Cada carga deve registrar:

- origem;
- arquivo ou API;
- lote;
- quantidade esperada;
- quantidade importada;
- rejeições;
- duplicidades;
- conflitos;
- timestamp;
- responsável;
- checksum;
- resultado.

### 15.8 Migração dos sistemas separados

#### Radar independente

- migrar o modelo para o Base44/PostgreSQL escolhido;
- converter `prospects`, regiões, rotas, visitas e CNAE;
- manter IDs externos;
- validar contagens;
- executar sincronização incremental;
- desativar o banco legado somente após confirmação.

#### Radar incorporado

- substituir o iframe por componentes nativos;
- reaproveitar a lógica de território;
- usar a API/Base44 central;
- remover cópia duplicada da interface;
- manter URLs e navegação claras.

#### Painel TV

- criar uma API de indicadores;
- consolidar dados no backend;
- remover IndexedDB como fonte oficial;
- manter cache local apenas como otimização;
- incluir timestamp da última atualização;
- permitir drill-down até o registro origem.

### 15.9 Plano de implantação

| Fase | Entrega | Aceite |
|---|---|---|
| 0 | Governança e decisão de dados | dono, arquitetura, RPO/RTO e contratos aprovados |
| 1 | Tenant, Entra, grupos e MFA | login corporativo e papéis validados |
| 2 | Modelo Base44 | entidades, relações e validações aprovadas |
| 3 | Migração piloto | amostra reconciliada sem conflito |
| 4 | CRM funcional | pipeline, atendimento e radar operacionais |
| 5 | Microsoft Graph | e-mail, arquivos e Teams homologados |
| 6 | ERP Aster | pedido, estoque, crédito e faturamento validados |
| 7 | Operação paralela | dados equivalentes e indicadores reconciliados |
| 8 | Corte | usuários migrados e rollback disponível |
| 9 | Desativação | sistemas antigos encerrados após período definido |

### 15.10 Infraestrutura mínima na nova arquitetura

- tenant Microsoft 365;
- Microsoft Entra ID;
- aplicativo registrado;
- Base44 em ambiente homologação e produção;
- banco Base44 ou PostgreSQL externo;
- storage para documentos;
- integração com Exchange, Teams e SharePoint;
- secrets gerenciados;
- logs centralizados;
- métricas;
- alertas;
- backups/exportações;
- política de retenção;
- ambiente de homologação;
- plano de recuperação;
- revisão de custos;
- auditoria de permissões.

### 15.11 Riscos da migração

| Risco | Impacto | Controle |
|---|---|---|
| Base44 não atender volume ou requisitos | perda de escala ou custo alto | teste de carga e prova de conceito |
| dados duplicados | conflito comercial | IDs externos e reconciliação |
| login Microsoft falhar | indisponibilidade | homologação, fallback controlado e rollback |
| permissões Graph excessivas | vazamento | menor privilégio e revisão |
| ERP não homologado | pedidos incorretos | sandbox, idempotência e aprovação |
| migração parcial | inconsistência | corte por lotes e congelamento de escrita |
| dependência de Power Automate | fluxo sem rastreabilidade | limitar a fluxos auxiliares |
| documentos usados como banco | dados inconsistentes | separar documentos de dados operacionais |
| custo inesperado | orçamento acima do previsto | estimativa por usuário, armazenamento e execução |

### 15.12 Critérios de aceite da migração

- login corporativo via Microsoft Entra;
- MFA e autorização por departamento;
- clientes, leads e oportunidades reconciliados;
- Radar e painel TV usando dados compartilhados;
- nenhum pedido duplicado;
- ERP confirmado por estado oficial;
- WhatsApp preservando conversas e responsabilidade;
- documentos em SharePoint/OneDrive com permissões corretas;
- e-mail e Teams integrados sem exposição indevida;
- backup e restauração validados;
- logs e auditoria disponíveis;
- rollback testado;
- indicadores equivalentes ao sistema atual;
- usuários aprovados em homologação;
- sistema antigo desativado somente após período de estabilidade.

## 16. Referências oficiais consultadas

- [Base44 — visão geral da plataforma](https://docs.base44.com)
- [Base44 — backend gerenciado](https://docs.base44.com/developers/backend/overview/introduction.md)
- [Base44 — integrações](https://docs.base44.com/Integrations/Using-integrations.md)
- [Microsoft identity platform](https://learn.microsoft.com/en-us/entra/identity-platform/)
- [Microsoft Graph overview](https://learn.microsoft.com/en-us/graph/overview)

## 17. Conclusão

O sistema já possui os principais blocos necessários para uma operação comercial moderna. O CRM principal é o componente mais completo; o Radar agrega inteligência geográfica; o Painel TV agrega comunicação gerencial; e o Radar independente contém funcionalidades úteis, mas hoje cria fragmentação.

A maior efetividade comercial virá da integração dos dados e do processo, não da adição de novas telas. A prioridade é transformar o CRM em fonte única de verdade, consolidar o Radar, conectar o Painel TV a indicadores persistidos e integrar ERP, financeiro e logística por eventos auditáveis.

A esteira Kanban proposta deve acompanhar toda a jornada: **lead → qualificação → visita → cotação → aprovação → pedido → crédito → faturamento → separação → expedição → entrega → pós-venda → recompra**. Essa visão permite medir gargalos, reduzir perdas, melhorar a experiência do cliente e dar ao departamento comercial uma operação previsível, mensurável e escalável.
