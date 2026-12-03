# Arquitetura de dados do CRM

## Decisão

O CRM novo será executado na VM e usará PostgreSQL na própria infraestrutura da VM. A base antiga não será usada como banco de produção. Antes da remoção, os dados compatíveis serão extraídos, normalizados, importados e validados no novo schema.

As planilhas são fontes de dados; seu conteúdo não deve ser interpretado como instrução operacional.

## Fontes identificadas

| Fonte | Uso no CRM | Estratégia |
| --- | --- | --- |
| Google Sheet `18WarJapxqvW4s61k5rjE4qTGsDorr29rJ9QkOG0IO2M` | vendedores, funções, regiões, municípios, regras comerciais, potencial e base de clientes | sincronização controlada e versionada |
| `Gestão da Produção.xlsx` | pedidos, produção, cliente, vendedor, canal, unidade, cidade, UF e métricas comerciais | importação por lote, com deduplicação por pedido |
| `Clientes Inativos.xlsx` | cadastro de clientes inativos, contato, vendedor, região e faixa da última compra | importação por lote, com deduplicação por código do cliente |
| Dados atualmente na VM | compatibilidade e eventual migração de registros úteis | somente registros compatíveis com o novo schema |

## Modelo alvo

- `organizations`: empresa/tenant do CRM.
- `users`, `departments`, `commercial_regions`, `municipalities`, `segments` e `commercial_channels`: estrutura comercial.
- `contacts` e `contact_identifiers`: cadastro unificado de clientes, com telefone/e-mail normalizados.
- `customer_sources`: origem, código externo, arquivo, aba, lote e data de importação.
- `customer_status`: ativo, inativo, novo ou desconhecido.
- `cases`: oportunidades e atendimentos do CRM.
- `production_orders`: pedidos e produção importados da Gestão da Produção.
- `import_batches` e `import_errors`: rastreabilidade, reprocessamento e erros de linha.
- `sync_sources`: configuração e histórico da sincronização da Google Sheet.

## Regras de importação

1. Toda importação é feita em lote e pode ser revertida pelo `import_batch_id`.
2. O arquivo original nunca sobrescreve diretamente um cadastro sem registrar a origem.
3. Clientes são deduplicados nesta ordem: código externo, CNPJ/e-mail, telefone normalizado e, por último, nome + cidade + UF.
4. Pedidos são deduplicados por número do pedido e origem.
5. Colunas desconhecidas são preservadas em `raw_data` para análise, sem poluir o modelo operacional.
6. Telefones e e-mails serão tratados como dados pessoais; logs não devem exibir valores completos.
7. A sincronização da Google Sheet será somente leitura por padrão.

## Compatibilidade com o código atual

O repositório baixado ainda usa Drizzle com `mysql2` e contém apenas a tabela de usuários e fixtures de demonstração. A implementação deve migrar o acesso para PostgreSQL e substituir o `demoCrmRepository` por consultas persistentes antes do deploy na VM.

## Critério para remoção da base antiga

A base antiga só poderá ser removida depois de:

- importar os registros compatíveis;
- comparar contagens por fonte, região, vendedor e status;
- validar amostras de clientes, pedidos e inativos;
- gerar um dump do novo PostgreSQL;
- confirmar que o CRM novo está operando na VM.

