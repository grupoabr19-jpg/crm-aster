INSERT INTO crm_departments(name)
SELECT department.name
FROM (VALUES
  ('Comercial'),
  ('Gestão'),
  ('Expedição'),
  ('Financeiro'),
  ('Logística')
) AS department(name)
WHERE NOT EXISTS (
  SELECT 1 FROM crm_departments existing
  WHERE lower(existing.name)=lower(department.name)
)
ON CONFLICT(name) DO NOTHING;
