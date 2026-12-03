# Prioridade 1 — Base única do CRM e do Radar

O PostgreSQL atual do CRM é a fonte de dados. O frontend do Radar consome seus dados pela API do CRM. As tabelas do Neon antigo não são necessárias.

## Nova ordem dos batches

### Critério atualizado para a primeira entrega

A [especificação de importação enviada pelo usuário](especificacao-importacao-planilhas.md) define o aceite do Batch 1. Ela substitui as regras anteriores de cabeçalho fixo, envio integral e correspondência de faturamento somente por nome.

Ordem interna: (1) leitura em Web Worker e seleção de aba/cabeçalho; (2) mapeamento revisável e normalização; (3) gravação em lotes de até 2.000 registros, histórico e retomada idempotente; (4) base principal, faturamento/reconciliação e margem; (5) respostas de formulário; (6) carga e reconciliação das fontes reais no CRM e Radar.

O faturamento deve localizar pelo código ou pelo nome com cidade/UF. Não criar clientes não encontrados nem transferir pedidos de outro cliente. Preservar clientes ativos fora da base. A opção de base completa nunca deve remover ou rebaixar clientes durante lotes parciais.

Situação: mapeamento conectado à gravação, lotes de até 2.000 linhas, retomada idempotente, histórico detalhado, proteção comercial e modos de base, faturamento, margem e respostas implementados. O fluxo antigo de envio integral foi desativado. Consulte [operação e validação](importacao-operacao.md). A carga e reconciliação das planilhas reais, o mapeamento de territórios e os demais batches continuam separados desta entrega de infraestrutura de importação.

| Ordem | Batches originais | Entrega |
| --- | --- | --- |
| 1 | 1 e integração de dados do 6 | Cadastro de referência, Clientes Inativos, itens da Gestão da Produção e mapeamento Varejo/Atacado. Conferir os dados na carteira e no Radar. |
| 2 | 3, 8 e 9 | Lead por parada, visita vinculada e justificativa de perda. Completar operações de cards, rotas e agenda. |
| 3 | 2 | Fechar perfil, indicadores, linha do tempo e validação dos vínculos com a base única. |
| 4 | 4 e 5 | WhatsApp, transferência, atendimento, prioridades e SLA. |
| 5 | 6 e 7 | Filtros do Radar, geolocalização, CNAE, prospecção e curadoria. |
| 6 | 10 | Navegação, compartilhamento e lembretes. |
| 7 | 11 | Pós-venda, faturamento, entrega e reativação. |
| 8 | 12 | Agentes de IA e revisão humana. |
| 9 | 13 | Relatórios reconciliados com os registros do CRM. |
| 10 | 0 e 14 | Fechar homologação, teste de restauração, observabilidade e auditoria. Manter validação e rollback durante todas as entregas. |

Para cada entrega, executar a checagem local, gerar os builds de frontend e backend, publicar na VM e verificar o bundle e os endpoints em produção.

1. **Batch 1 — Importação administrada.** Adicionar Configurações → Importação de planilhas, com seleção explícita da fonte, prévia, validação, histórico e rejeições. Importar em homologação e conferir contagens, duplicidades e reprocessamento antes da carga da produção.
2. **Batch 1 — Identidade e dados comerciais.** Manter o UUID interno para preservar relacionamentos. Usar CNPJ normalizado como identificador comercial prioritário quando disponível. Usar código, telefone e e-mail como chaves auxiliares e enviar colisões para revisão. Gestão da Produção alimenta pedidos e linhas de produtos. Inativos fornece a carteira, crédito, última compra, vendedor e região. Comparar datas antes de atualizar o status.
3. **Batch 6 — Territórios e Radar.** Mapear a planilha de rotas para regiões, vendedores, cidades-polo e coordenadas nas tabelas atuais. Efetuar a associação com clientes pelo código ou CNPJ quando constar na planilha. Usar a mesma projeção de cliente nas telas do CRM e do Radar. Verificar os filtros e o mapa com dados da carga.
4. **Batches 3, 8 e 9 — Rota, lead e visita.** Na seleção de paradas, permitir criar leads em lote com confirmação do vendedor. Vincular cada card à parada, ao cliente e ao vendedor. Repetir a ação deve retornar o card existente. A entrada do Kanban deve abrir o relatório da visita. Se houve perda, exigir motivo no relatório e gravar o resultado e a movimentação juntos.
5. **Batches 11, 13 e 14 — Validação.** Reconciliar faturamento e inatividade com as planilhas. Validar permissões, reimportação, visitas e perda. Gerar os builds e verificar a versão publicada.

### Entregas concluídas em produção

- Territórios: whitelist de Varejo por cidade atual, Atacado por DDD/vendedor e fallback Atacado sem vendedor; filtros do Radar usam o vínculo persistido do cliente.
- Rota e visita: salvar rota cria cards vinculados às paradas; relatório de visita registra foto/localização, mantém oportunidade em andamento ou encerra em Ganho/Perda; perda exige justificativa.
- Perfil do cliente: canal, território, vendedores, crédito, compras, faturamento histórico, produtos e linha do tempo unificada com mensagens, visitas, oportunidades, cotações e pedidos.
- Atendimento: busca funcional, prioridade baixa/normal/alta/urgente, SLA de primeira resposta e resolução, sinalização de vencimento, atribuição/transferência auditável e proteção de conversas atribuídas a outro operador.

## Formatos identificados

- **Clientes Inativos.** A aba tem 23.424 posições de dados e inclui código do cliente, nome, contatos, crédito, faixa da última compra, vendedor, região e segmento. O cabeçalho não inclui CNPJ.
- **Gestão da Produção.** A aba tem 54.787 posições de dados e usa uma linha por item ou evento de produção. Inclui número do pedido, cliente, item, quantidade, valores, nota fiscal e datas de entrega. O cabeçalho não inclui CNPJ nem código do cliente. O nome deve servir para revisão de vínculo quando não houver identificador confiável.
- **Cadastro de referência.** A aba `Base de clientes` da planilha Regiões de atendimento tem as colunas Código do cliente, Nome / Razão Social, CNPJ, CEP e Endereço. Usar esse cadastro para preencher identificadores e endereço. Cruzar Inativos por código do cliente. Para Gestão da Produção, aceitar vínculo por nome normalizado somente se identificar um único cadastro. Separar nomes ambíguos para revisão.
- **Mapeamento de Rotas.** A mesma planilha contém as abas `Varejo` e `Atacado`. As cidades atuais listadas em `Varejo` formam a whitelist de varejo; municípios apenas potenciais e todo cliente fora dessa whitelist são Atacado. A aba `Atacado` distribui vendedor por DDD, e cidades fora dos DDDs cobertos permanecem no canal Atacado sem vendedor definido. Tratar os formatos separadamente e excluir abas de dashboard e análises da carga.

## Territórios publicados em 29/11/2026

A sincronização lê diretamente as abas `Varejo` e `Atacado`, grava regiões e municípios no PostgreSQL do CRM e reclassifica a carteira. O Radar filtra clientes pela região gravada, sem estimar território por raio. A atualização pode ser refeita em Configurações → Importação de planilhas e também é executada depois da importação de uma nova base principal.

Resultado validado na VM: 8 regiões e 87 cidades atuais de varejo, 279 municípios potenciais, 3 carteiras de atacado por DDD e uma carteira de atacado sem vendedor definido. Nenhuma cidade da planilha ficou sem reconhecimento.
