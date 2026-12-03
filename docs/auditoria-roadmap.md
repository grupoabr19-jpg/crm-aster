# Auditoria do roadmap do CRM Aster

A base única do CRM e do Radar passa à frente das demais entregas. Consulte o [plano da base única](base-unica-crm-radar.md).

Inventário do código local. As referências indicam pontos de partida para implementação. O aceite de cada batch exige testar os fluxos de ponta a ponta em homologação.

| Batch | Base encontrada | Próxima entrega e critério de aceite |
| --- | --- | --- |
| 0 | Autenticação local, perfis e serviço systemd | Limpar o template, revisar autorização no servidor e validar backup, restauração, migrações e rollback em ambiente isolado. |
| 1 | `server/db.ts`, `server/importSpreadsheet.ts`, `ContactList.tsx` | Consolidar fontes por CNPJ normalizado. Resolver conflitos de identificadores auxiliares, preservar campos comerciais e apresentar prévia, rejeições e histórico. A reimportação deve atualizar sem duplicar. |
| 2 | `server/customerProfile.ts` e lista de clientes | Completar históricos, métricas, recomendações e ações vinculadas ao mesmo cliente. Validar com e sem histórico de compra. |
| 3 | `Pipeline.tsx`, `server/commercial.ts` | Validar rolagem e movimentação, completar dados e ações do card e automatizar transições com histórico. Eventos repetidos devem manter uma oportunidade por conversa. |
| 4 | `Service.tsx`, `server/conversations.ts`, `server/evolution.ts` | Testar identidade, grupos, mídias e recibos com Evolution de homologação. Completar arquivamento, lixeira, vínculo com clientes e transferência entre filas. |
| 5 | Status aberto, em espera e fechado em `server/routers.ts` | Implementar ações da fila, espera superior a 10 minutos, ordenação, prioridade e SLA por departamento. Validar com tempos controlados. |
| 6 | `RadarComercial.tsx`, `server/radar.ts` e projeto Radar separado | Incorporar mapa, filtros, buscas, correção de coordenadas e empresas próximas com dados da base única. |
| 7 | Scripts de CNAE, descoberta e curadoria no Radar | Integrar enriquecimento, classificação, aprovação e criação idempotente de prospect e oportunidade. |
| 8 | Criação de rota no CRM e implementação no Radar | Integrar edição, ordenação, horários e ciclo de status. Validar persistência e duplicação de rotas. |
| 9 | Código de visitas no Radar | Integrar agenda, check-in, foto, resultados e ações comerciais com histórico no cliente. |
| 10 | Navegação no Radar e envio de texto via Evolution | Integrar links por parada, compartilhamento e lembretes com registro e prevenção de disparos repetidos. |
| 11 | `server/sales.ts`, `server/operations.ts` | Completar marcos de faturamento e entrega e automatizar reativação por inatividade. Registrar respostas e impedir disparos repetidos. |
| 12 | `server/aiAgents.ts` e configuração de agentes | Integrar triagem ao atendimento, registrar decisões, aplicar extrações validadas e permitir intervenção humana. |
| 13 | Relatório agregado em `server/operations.ts` | Completar indicadores por dimensão e período e reconciliar totais com os registros de origem. |
| 14 | Testes iniciais e artefatos locais de deploy | Rodar testes de integração, adicionar monitoramento e auditoria e ensaiar deploy separado, validação e rollback. |

Executar na ordem do roadmap. O Batch 1 define a identidade usada por perfil, funil, atendimento e Radar. Os fluxos de rota e visita precedem compartilhamento e lembretes. Os relatórios devem ser reconciliados com os eventos já implementados.

## Permissões observadas

- Administração de usuários exige perfil administrador.
- Operador e supervisor compartilham os procedimentos autenticados para edição de configurações, instâncias Evolution, campanhas e agentes.
- A listagem de conversas recebe o e-mail do usuário. Os procedimentos de mensagens, notas e alteração de conversas chamam o serviço por identificador. A autorização por conversa e departamento precisa ser conferida em cada operação.
