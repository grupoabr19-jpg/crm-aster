# Importação de planilhas

Configurações → Importação de planilhas (administradores). Clientes abre o mesmo fluxo. A importação anterior de arquivo integral foi desativada para impedir que contorne as regras novas.

1. Carregar Excel ou texto delimitado; leitura em Web Worker. CSV preserva códigos com zeros e reconhece UTF-8/Windows-1252.
2. Escolher a aba, corrigir a linha do cabeçalho e revisar o mapeamento sugerido. A prévia não grava dados.
3. Escolher base, faturamento, margem ou respostas de formulário. Base exige código e nome; formulários exigem código. Faturamento não cria clientes e só aceita nome com localização, sem ambiguidade. Margem pode usar nome único, sem alterar o cadastro ou fila.
4. Importar: lotes sequenciais com até 2.000 linhas. Cada lote é uma transação; erros de dados rejeitam a linha individualmente. Falha técnica desfaz o lote inteiro, preservando os anteriores.
5. Consultar contagens, erros/divergências com número da linha e baixar relatório JSON. Histórico e responsável ficam no PostgreSQL.
6. Retomar somente lotes pendentes. Os registros preparados ficam temporariamente no IndexedDB do navegador, por usuário. Ao concluir, são removidos. Limpar o armazenamento do navegador perde a cópia para retomada, mas não os dados já gravados nem o histórico no servidor.

Cada lote possui hash do conteúdo e chave única por importação/posição. Reenviar um lote confirmado devolve seu resultado anterior; trocar seu conteúdo é recusado. Mudar o mapeamento exige nova importação. Linhas rejeitadas por dados devem ser corrigidas no arquivo e enviadas em uma nova importação.

Clientes ativos fora da base são preservados em todos os modos e excluídos da rotina automática de reativação. A opção de base completa não remove nem rebaixa clientes ausentes. Pedidos não são transferidos entre clientes. Linhas de produção são identificadas por pedido, item e nota fiscal; linhas divergentes com a mesma chave dentro da importação são reportadas, nunca somadas silenciosamente.

Formulários preservam os campos mapeados. Somente o desfecho explícito “Reativado”/“Cliente reativado” muda o status; clientes protegidos continuam intocados. Margem pode acrescentar pontos conforme limite informado na tela, sem acumular pontos a cada reimportação.

## Validação

- `server/spreadsheet.test.ts`: cabeçalhos, mapeamento, números, datas, textos e extração de valores.
- `server/auth.logout.test.ts`: autorização administrativa das operações.
- `tools/check-import-worker.mjs`: executa o worker do build com CSV e XLSX, zeros à esquerda, acentos, porcentagens e datas Excel.
- `tools/check-spreadsheet-db.ts`: PostgreSQL em esquema temporário isolado; base, rejeições, idempotência, pedido conflitante, correspondência, margem, formulários, isolamento entre organizações, falha injetada e rollback/retomada com 2.002 linhas. O esquema é removido ao final.

A migração `0020_spreadsheet_runs.sql` adiciona histórico de lotes, vínculo de pedidos por cliente, itens importados e respostas. A publicação deve aplicar essa migração, com backup verificado, antes de trocar o serviço. A migração é aditiva e compatível com rollback do bundle anterior.
