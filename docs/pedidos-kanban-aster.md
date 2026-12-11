# Pedidos no Kanban e integração comercial Aster

## Estado deste lote

O popup do card do funil e o perfil do cliente permitem criar, listar e retomar rascunhos locais de pedido. Cada rascunho é um registro independente, preserva cliente, negociação opcional, endereço e condições como snapshot, itens, quantidades, unidade, peso, totais e trilha de alterações. A referência CRM é estável e gerada no banco.

O botão de envio permanece bloqueado. O CRM não envia pedidos e não apresenta aceite fictício do ERP. Itens e preços digitados são identificados como informados manualmente e não verificados; não há consulta de estoque nem conversão automática de unidades. Nenhuma planilha de clientes ou prospects foi importada.

## Matriz de capacidades verificadas

| Capacidade | Estado | Evidência encontrada |
|---|---|---|
| Login no Portal do Cliente | Confirmada para o portal | Documentação descreve `POST /v1/login` e token Bearer. |
| Dados do usuário do portal | Confirmada para o portal | `GET /v1/me`; descrição diz retornar o usuário autenticado, embora o título da seção seja “Refresh token”. |
| Consulta de contas/unidades | Confirmada para o portal | `GET /v1/contas` e `GET /v1/contas/{contaId}`; exemplos são condomínios/unidades. |
| Convites e visitantes | Confirmada para o portal | Rotas de leitura e escrita para convites/visitantes. |
| Busca e cadastro de cliente comercial ABR | Pendente | Não consta na documentação consultada; nenhuma integração comercial correspondente foi encontrada no código/configuração deste CRM. |
| Catálogo e especificação de produtos | Pendente | Nenhum contrato comercial Aster ou catálogo conectado foi encontrado. |
| Preços e regras comerciais | Pendente | Nenhum endpoint/fonte homologada encontrado. |
| Estoque, reserva e disponibilidade por filial | Pendente | Nenhum endpoint/fonte homologada encontrado. |
| Criar/consultar/cancelar pedido de venda | Pendente | A API pública consultada documenta o portal de visitantes, sem rotas de pedido comercial. |
| Atualização de status por webhook/consulta | Pendente | Nenhum contrato de vendas, webhook ou referência externa foi encontrado. |
| Steel Flow | Pendente | Nenhum cliente ou configuração de integração aplicável foi encontrado nesta revisão. |

Fonte pública revisada: [Documentação da API Portal do Cliente Aster](https://api.portaldocliente.aster.com.br/docs/), consultada em 9 de dezembro de 2026. Ela não comprova acesso ao ERP comercial da ABR.

## Dependências para habilitar envio real

O fornecedor precisa confirmar por escrito: URL/versionamento do ERP de vendas; ambiente de homologação e credenciais técnicas; escopos/permissões; consulta e vínculo de cliente por código e documento; catálogo, unidades e fatores de conversão; preço e validade; estoque por filial e semântica de reserva; criação de pedido com referência idempotente; consulta por referência/ID; estados brutos e transições; cancelamento; webhooks ou política de sincronização; limites, timeouts e tratamento de respostas ambíguas.

## Migração e operação

`drizzle/0051_order_drafts.sql` cria tabelas de rascunhos, itens e eventos. Não foi aplicada a nenhum banco neste lote. Deve ser executada pelo procedimento de migração/backup da VM depois de revisar a divergência conhecida entre o journal Drizzle local e o PostgreSQL de produção.
