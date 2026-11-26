# Entregas — primeira fatia do CRM Grupo ABR

**Estado geral:** protótipo navegável implementado com fixtures fictícias; checagem TypeScript e build passaram; 12 testes passaram; servidor WebDev respondeu com HTTP 200 em `/` e `/api/health`, e o manifesto de rotas foi servido corretamente. A autenticação Manus é preservada no código, mas não foi homologada por login interativo nesta execução. PocketBase/VM e dados reais continuam pendentes.

## 1. Protótipo navegável com dados fictícios identificados — implementado

- Entregar uma interface navegável com dados fictícios claramente identificados.
- Mostrar estados claros de carregamento, vazio, erro e acesso restrito onde aplicável; status deve ter texto além de cor.
- Priorizar computador com adaptação para celular; usar ABR Azul `#253575` e Laranja `#F18800`.
- A navegação da fatia inclui Início, Clientes, Kanban e simulação de roteamento, com acesso ao detalhe e ao cenário de venda demonstrativo.
- Não mostrar qualquer ação simulada como enviada, faturada ou conectada em produção.

**Evidência:** manifesto `/` servido com HTTP 200, app compilada e adaptada a breakpoints; todas as ações locais carregam avisos de demonstração. As fixtures não são dados reais.

## 2. Login e identidade — implementado no código; OAuth real não homologado interativamente

- Implementar login individual pelo Manus OAuth real do starter e preservar sessão/autorização real; sem usuário fictício, bypass de autenticação em Preview ou senha de demonstração simulada.
- O login de demonstração significa demonstrar o CRM após autenticação real; os registros comerciais exibidos são fictícios e identificados como tal.
- Preservar usuário e autoria histórica; não apagar dados nem alterar credenciais do starter.

**Evidência/limite:** a tela usa Manus OAuth e `useAuth` do starter, sem login mock. A sessão deve ser validada no Preview/ambiente autorizado; nenhum fluxo OAuth interativo foi executado nesta etapa.

## 3. Clientes e referência de negócio — implementado com fixtures em memória

- Cada fixture usa UUID interno imutável e protocolo provisório pesquisável; mostrar o protocolo como referência de demonstração. O futuro código Aster não é simulado como cadastrado.
- Permitir busca demonstrativa por nome, protocolo fictício e contato de fixture, sem tratar telefone isolado como identidade única.
- Exibir responsável comercial da fixture, rota, segmento, histórico de compra e atendimento com indicação explícita de que a atribuição é fictícia.
- Não incluir dados pessoais reais nas fixtures.

**Evidência/limite:** busca e ficha de clientes operam na sessão; mudanças não persistem após recarregar a página.

## 4. Simulação de roteamento — implementada e coberta por testes

- Identificar cidade e UF de entrega; usar CEP apenas para resolver dúvida e não usar DDD como regra primária.
- Simular encaminhamento pela combinação de município/UF, varejo ou atacado e função comercial, com aviso visível de que a tabela de rotas é fictícia e não foi importada/homologada.
- No varejo, suportar na regra as funções VAREXT, VARE, VCORP e Construção Civil em Cambuí/microrregião; permitir que a mesma pessoa cubra VARE e VCORP na mesma rota.
- No atacado, manter regra separada de cidade, DDD auxiliar e vendedor externo; os dados exibidos são apenas exemplos fictícios.
- Campos incompletos, classificação/escala ausente ou dois responsáveis igualmente elegíveis devem resultar em revisão humana, nunca em atribuição silenciosa.
- Lead em rota de outro vendedor deve retornar responsável vigente segundo grupo/função na regra simulada; histórico de vendas permanece associado ao vendedor original.

**Evidência/limite:** 5 testes cobrem responsável único, VARE/VCORP, conflito, DDD auxiliar e campos incompletos. As regras e responsáveis são fixtures; não se confirmou a rota real da ABR.

## 5. Kanban e cenário fictício de venda, pedido e primeira NF — implementados como demonstração

- Mostrar etapas configuráveis de demonstração: Oportunidade → Contato → Qualificação → Cotação → Venda ganha ou Perdida; permitir alterar etapa manualmente e mostrar histórico demonstrativo.
- Um pedido informado marca a oportunidade como “Venda ganha — pedido feito” no cenário e diferencia vínculo aguardando confirmação do vínculo representado pelo fixture; não afirmar integração real.
- O cenário de demo deve mostrar pedido, item(ns), primeira NF válida, faturamento parcial/completo apenas se o fixture declarar, e abertura de carteira de recorrência/pós-venda como estado demonstrativo.
- Não misturar status de produção, picking, entrega e faturamento com a etapa do funil.
- Uma eventual demonstração de cancelamento mantém o cliente na carteira e distingue pedido remanescente de cancelamento de todos os pedidos; não presumir cancelamento por ausência em uma extração.
- O cenário deve exibir aviso de que nenhuma operação foi gravada no Aster nem representa faturamento real.

**Evidência/limite:** seletor acessível move cartões localmente; reproduzir cenário associa os identificadores `PED-DEMO-*` e `NF-DEMO-*` apenas à fixture e mostra pós-venda demo. Importação, conciliação, histórico persistente, cancelamento e carteira real ficam fora desta fatia.

## 6. Auditoria visual, adaptador e limites da fatia — adaptador demo implementado; produção pendente

- A tela deve identificar estado de integração ausente/simulado. Nenhuma mensagem deve aparecer como enviada, pedido como faturado, NF como real ou conexão como pronta sem evidência do fornecedor.
- Fixtures e regra simulada ficam isoladas da interface para futura substituição por adaptador PocketBase.
- Não conectar PocketBase sem VM/endpoint e regras de acesso definidos; PocketBase na VM será SQLite embutido. O MySQL gerenciado já provisionado fica sem uso e sem alterações.
- Não considerar WhatsApp, IA, Aster, importações reais, dashboards auditáveis, forecast ou persistência multiusuário como entregues nesta fatia.
- Após a implementação, informar o que foi demonstrado, o que foi homologado com dados reais e o que depende de fornecedor/VM. O envio ao GitHub só ocorrerá depois que o usuário indicar o repositório.

**Evidência/limite:** `demoCrmRepository` separa fixtures da interface e não faz chamadas remotas; sem PocketBase/VM, integrações ou gravação no MySQL. O usuário ainda indicará o repositório GitHub para um envio posterior.
