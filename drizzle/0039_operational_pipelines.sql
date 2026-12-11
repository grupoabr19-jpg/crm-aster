INSERT INTO crm_pipelines (name,kind)
SELECT x.name,x.kind FROM (VALUES
  ('Comercial','commercial'),
  ('Logístico','logistics'),
  ('Financeiro','finance'),
  ('Pós-venda','after_sales')
) x(name,kind)
WHERE NOT EXISTS (SELECT 1 FROM crm_pipelines p WHERE p.kind=x.kind);

INSERT INTO crm_pipeline_stages (pipeline_id,name,position,color)
SELECT p.id,s.name,s.position,s.color
FROM crm_pipelines p
JOIN (VALUES
  ('commercial','Entrada',1,'#5278e9'),('commercial','Qualificação',2,'#5278e9'),('commercial','Cotação',3,'#d79428'),('commercial','Negociação',4,'#d79428'),('commercial','Ganho',5,'#278356'),('commercial','Perda',6,'#b03849'),
  ('logistics','Pedido recebido',1,'#5278e9'),('logistics','Separação',2,'#d79428'),('logistics','Expedição',3,'#d79428'),('logistics','Em trânsito',4,'#5278e9'),('logistics','Entregue',5,'#278356'),
  ('finance','A faturar',1,'#5278e9'),('finance','Faturado',2,'#d79428'),('finance','Cobrança',3,'#d79428'),('finance','Pago',4,'#278356'),('finance','Inadimplente',5,'#b03849'),
  ('after_sales','Acompanhar entrega',1,'#5278e9'),('after_sales','NPS pendente',2,'#d79428'),('after_sales','Recompra',3,'#278356'),('after_sales','Encerrado',4,'#64748b')
) s(kind,name,position,color) ON s.kind=p.kind
WHERE NOT EXISTS (SELECT 1 FROM crm_pipeline_stages existing WHERE existing.pipeline_id=p.id);
