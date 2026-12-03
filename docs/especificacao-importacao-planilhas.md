O sistema de importação funciona em etapas: leitura do arquivo, identificação da estrutura, conferência dos dados, preparação dos registros, processamento em lotes e apresentação do resultado.
1. Seleção do arquivo
O usuário pode:
- Selecionar um arquivo pelo botão de upload;
- Arrastar o arquivo para a área de importação;
- Escolher uma aba específica quando a planilha possui várias abas.
São aceitos arquivos de texto delimitado e planilhas do Excel.

A leitura ocorre no navegador, em segundo plano, para evitar que a tela fique travada durante o processamento de arquivos grandes.
2. Leitura da planilha
O sistema abre o arquivo e analisa suas abas.

Para cada aba, ele identifica:
- Nome da aba;
- Quantidade aproximada de linhas;
- Colunas existentes;
- Primeiras linhas de dados;
- Se a aba parece ser uma tabela normal, resumo, tabela dinâmica ou aba auxiliar.
Quando nenhuma aba é escolhida manualmente, o sistema tenta selecionar automaticamente a aba mais provável de conter os dados principais. Abas com nomes relacionados a base, dados ou faturamento recebem prioridade. Abas de resumo ou tabela dinâmica têm prioridade menor.
3. Identificação do cabeçalho
O sistema não exige que o cabeçalho esteja obrigatoriamente na primeira linha.

Ele analisa as primeiras linhas e procura aquela que apresenta maior quantidade de textos descritivos, como nomes de campos. Com isso, consegue ignorar:
- Linhas vazias no início;
- Títulos gerais da planilha;
- Informações adicionais antes da tabela;
- Estruturas de tabela dinâmica.
Depois disso:
- Cada coluna recebe um nome;
- Colunas sem nome recebem um nome provisório;
- Colunas repetidas são diferenciadas;
- As linhas abaixo do cabeçalho são transformadas em registros;
- Linhas completamente vazias são descartadas.
4. Detecção automática do layout
Após identificar os cabeçalhos, o sistema procura padrões conhecidos para entender que tipo de planilha foi enviada.

Ele pode reconhecer, por exemplo:
- Uma base completa de clientes;
- Uma lista de clientes inativos;
- Uma planilha de faturamento;
- Uma planilha com dados de margem;
- Uma estrutura genérica de clientes.
A identificação considera a presença de campos como:
- Código do cliente;
- Nome ou razão social;
- Pedido;
- Faturamento;
- Nota fiscal;
- Peso;
- Margem;
- Frequência de compras;
- Dias sem faturar;
- Segmento;
- Região;
- Vendedor.
O sistema também normaliza os nomes dos cabeçalhos antes da comparação. Isso permite reconhecer diferenças de:
- Maiúsculas e minúsculas;
- Acentuação;
- Espaços extras;
- Pontuação;
- Abreviações comuns;
- Pequenas variações de escrita.
5. Mapeamento das colunas
Depois da leitura, o sistema associa as colunas da planilha aos campos que serão utilizados na importação.

O mapeamento pode ser sugerido automaticamente, mas o usuário pode revisá-lo e alterá-lo.

Os principais campos possíveis são:
- Código do cliente;
- Nome ou razão social;
- Telefone;
- WhatsApp;
- E-mail;
- Cidade;
- Estado;
- Região;
- Vendedor;
- Segmento;
- Data da última compra;
- Valor da última compra;
- Peso ou tonelagem;
- Valor histórico;
- Quantidade de compras;
- Número do pedido;
- Dias sem faturar;
- Faixa de inatividade.
Além desses, alguns campos complementares podem ser identificados automaticamente quando aparecem na planilha, como:
- Canal;
- Margem percentual;
- Margem em reais;
- Peso faturado;
- Frequência de compras;
- Tipo de vendedor.
O usuário visualiza uma prévia das primeiras linhas para confirmar se o mapeamento está correto.
6. Escolha do tipo de importação
O sistema possui três comportamentos principais.
Base principal
Usado quando a planilha representa a base completa de clientes.

Nesse modo:
- O código do cliente é obrigatório;
- O nome do cliente é obrigatório;
- Clientes existentes são atualizados;
- Clientes que ainda não existem são criados;
- Dados cadastrais e comerciais podem ser atualizados;
- Indicadores de compra e inatividade são recalculados;
- A situação do cliente pode ser ajustada conforme os dados recebidos.
Faturamento e reconciliação
Usado quando a planilha contém informações de faturamento, pedidos ou compras realizadas.

Nesse modo:
- O registro pode ser localizado pelo código;
- Quando não há código, pode ser localizado pelo nome combinado com cidade ou estado;
- O sistema evita vinculações frágeis apenas pelo nome;
- Registros sem correspondência não são criados automaticamente;
- Valores, pesos, datas e pedidos são atualizados no cliente encontrado;
- O sistema verifica se o pedido já pertence a outro cliente;
- Pedidos conflitantes não são transferidos;
- As divergências são registradas para análise.
Enriquecimento de margem
Usado quando a planilha contém informações de margem.

Nesse modo:
- O cliente precisa ser localizado previamente;
- A margem percentual pode ser atualizada;
- A margem em reais pode ser atualizada;
- Dados cadastrais e fila de atendimento não são substituídos;
- Clientes não encontrados são contabilizados como sem correspondência;
- Uma margem acima do limite definido pode gerar aumento no indicador de pontuação do cliente.
O modo pode ser sugerido automaticamente, mas o usuário pode alterá-lo manualmente.
7. Validações antes do envio
Antes de iniciar a gravação, o sistema verifica se:
- Existe um arquivo carregado;
- Existem linhas válidas;
- O código ou o nome foi associado a alguma coluna;
- No modo de base principal, código e nome estão preenchidos;
- Os campos essenciais não estão completamente ausentes.
Se a configuração estiver incompleta, a importação não começa e o usuário recebe uma mensagem explicando o que precisa ser corrigido.
8. Normalização dos dados
Antes da gravação, os valores são convertidos para formatos consistentes.
Textos
Os textos podem ser:
- Removidos de espaços extras;
- Convertidos para maiúsculas quando necessário;
- Limpados de caracteres desnecessários;
- Normalizados para facilitar comparações.
Números
O sistema reconhece valores como:
- 253,08;
- 1.234,56;
- 1,234.56;
- Valores com símbolo monetário;
- Valores armazenados como número ou texto.
Assim, valores financeiros, pesos e quantidades são convertidos para números antes de serem comparados ou gravados.
Datas
As datas são verificadas antes de serem usadas.

Datas inválidas, vazias ou fora de um intervalo aceitável não são utilizadas para cálculos. Quando a data da última compra é válida, o sistema calcula a quantidade de dias desde essa compra.
9. Localização dos clientes
O sistema primeiro reúne os códigos e nomes presentes no lote atual. Depois consulta somente os clientes relacionados àquele lote, evitando carregar toda a base a cada etapa.

A localização segue esta ordem:
1. Correspondência pelo código do cliente;
2. Correspondência pelo nome junto com cidade ou estado;
3. Correspondência somente pelo nome em situações permitidas.
No modo de faturamento, a correspondência apenas pelo nome é restringida para evitar que empresas diferentes com nomes semelhantes sejam confundidas.

O sistema também mantém contadores separados para:
- Correspondências pelo código;
- Correspondências pelo nome;
- Clientes não encontrados;
- Registros ignorados por conflito;
- Registros que não sofreram alterações.
10. Regras de proteção
Clientes marcados como ativos fora da base são protegidos.

Quando um registro possui essa condição:
- Ele não é reativado automaticamente;
- Não volta para a fila de atendimento;
- Não tem essa condição removida;
- É contabilizado como ignorado ou inalterado.
Essa regra vale para os diferentes modos de importação.
11. Processamento em lotes
A planilha não é enviada inteira de uma só vez.

O sistema:
1. Converte todas as linhas para o formato interno;
2. Divide os registros em lotes de até 2.000 linhas;
3. Envia um lote por vez;
4. Aguarda o resultado de cada lote;
5. Soma os resultados parciais;
6. Atualiza a barra de progresso.
Esse modelo reduz o risco de lentidão, interrupção ou limite de comunicação em planilhas grandes.

O progresso informa:
- Número do lote atual;
- Total de lotes;
- Intervalo de linhas sendo processado;
- Percentual concluído;
- Quantidade de linhas já enviada.
12. Processamento de cada linha
Cada linha é processada individualmente.

O sistema:
1. Lê os campos mapeados;
2. Limpa e normaliza os valores;
3. Valida os campos obrigatórios;
4. Procura o cliente correspondente;
5. Decide se deve criar, atualizar, ignorar ou rejeitar;
6. Compara os valores novos com os atuais;
7. Grava somente quando existe alteração.
Se uma linha apresentar problema, ela é rejeitada individualmente. O erro não interrompe automaticamente o restante do lote.
13. Tratamento da base principal
Quando o cliente já existe:
- Os dados recebidos são comparados com os dados atuais;
- Campos diferentes são atualizados;
- Campos iguais permanecem como estão;
- O registro é classificado como atualizado ou inalterado.
Quando o cliente não existe:
- Um novo cliente é criado;
- Os dados disponíveis são preenchidos;
- O registro é classificado como novo.
O sistema também calcula ou atualiza informações como:
- Dias sem faturar;
- Faixa de recência;
- Frequência de compras;
- Ticket médio;
- Indicadores relacionados a faturamento e tonelagem;
- Pontuação de prioridade.
A faixa de recência pode separar clientes em grupos como:
- Compra recente;
- Entre 60 e 89 dias;
- 90 dias ou mais sem compra.
14. Tratamento do faturamento
No modo de faturamento, o sistema atualiza informações comerciais do cliente encontrado.

Entre os dados tratados estão:
- Valor faturado;
- Peso;
- Data do pedido;
- Número do pedido;
- Confirmação do pedido;
- Situação de reconciliação.
O número do pedido é validado para garantir que não esteja associado a outro cliente.

Se o pedido já estiver vinculado a outro cliente:
- O cliente atual não recebe o pedido;
- O faturamento não é alterado indevidamente;
- A linha é marcada como divergente;
- O proprietário original do pedido é preservado.
Quando o pedido esperado e o pedido recebido são iguais, ele é marcado como validado.
15. Substituição total
Existe uma opção para indicar que a planilha representa a base completa.

Essa opção é tratada com proteção porque os dados são enviados em lotes. A simples ausência de um cliente em um lote não significa que ele esteja ausente da planilha inteira.

Por isso, o sistema não remove ou rebaixa clientes automaticamente durante o processamento parcial dos lotes. Essa proteção evita alterações indevidas na fila de atendimento.
16. Registro do histórico
Ao final de cada lote, o sistema grava um histórico da importação no banco de dados.

Esse histórico contém informações como:
- Arquivo processado;
- Tipo de importação;
- Quantidade total de linhas;
- Quantidade de novos registros;
- Quantidade de atualizações;
- Quantidade de registros inalterados;
- Quantidade de rejeições;
- Correspondências encontradas;
- Registros sem correspondência;
- Pedidos validados;
- Pedidos divergentes;
- Clientes protegidos;
- Detalhes dos erros;
- Divergências encontradas;
- Usuário responsável;
- Status da operação.
17. Resultado apresentado ao usuário
Depois que todos os lotes terminam, o sistema consolida os resultados e exibe:
- Total de linhas processadas;
- Novos clientes;
- Clientes atualizados;
- Clientes inalterados;
- Linhas rejeitadas;
- Clientes encontrados pelo nome;
- Clientes sem correspondência;
- Pedidos validados;
- Pedidos divergentes;
- Registros ignorados por proteção;
- Lista de erros;
- Lista de divergências;
- Quantidade de lotes concluídos;
- Quantidade de lotes com falha.
18. Reprocessamento de lotes com falha
Se algum lote falhar, os demais lotes concluídos continuam gravados.

O sistema guarda os lotes que falharam e oferece a opção de reenviar somente esses lotes. Assim, não é necessário repetir a importação inteira.

Durante o reprocessamento:
- Apenas os lotes pendentes são enviados novamente;
- Os resultados são incorporados ao resumo original;
- Lotes corrigidos deixam de aparecer como falhos;
- O usuário é informado se ainda restarem problemas.
19. Importação de respostas de formulário
Existe também uma área específica para importar respostas estruturadas.

O fluxo é semelhante:
1. O arquivo é carregado;
2. As colunas são identificadas;
3. O sistema sugere o vínculo dos campos;
4. O usuário revisa o mapeamento;
5. As linhas são convertidas para um formato padronizado;
6. Linhas sem código de cliente válido são descartadas;
7. Datas, valores, pesos e textos são normalizados;
8. As respostas são enviadas para gravação;
9. O resultado é exibido.
Essa modalidade trata informações como:
- Código e nome do cliente;
- Operador responsável;
- Início e conclusão do atendimento;
- Motivo de interrupção;
- Avaliação;
- Ocorrência de erro;
- Natureza e setor da falha;
- Anexos;
- Necessidade de retorno;
- Probabilidade de retomada;
- Desfecho;
- Valor potencial;
- Peso potencial;
- Observações.
Quando um campo de valor ou peso contém texto junto com o número, o número é extraído e o texto pode ser preservado como observação.

No final, o sistema informa:
- Quantidade de respostas importadas;
- Clientes não encontrados;
- Clientes reativados;
- Registros rejeitados ou inválidos;
- Mensagens de erro, quando existirem.
Esse fluxo pode ser replicado em outra ferramenta mantendo a mesma sequência: interpretar o arquivo, descobrir o cabeçalho, permitir o mapeamento, validar os registros, normalizar os dados, processar em lotes, aplicar regras de correspondência e apresentar um relatório detalhado da operação.