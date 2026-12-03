#!/usr/bin/env bash
set +e
set -u
set -a
source /opt/abr-crm-aster/.env
set +a
printf 'release='; readlink -f /opt/abr-crm-aster/current
printf 'service='; systemctl is-active abr-crm-aster.service
printf 'health='; curl -sS -o /dev/null -w '%{http_code}\n' https://grupoabr.agenciaverticale.com.br/api/health
printf 'asset='; curl -fsS https://grupoabr.agenciaverticale.com.br/ | grep -o 'index-[A-Za-z0-9_-]*\.js' | head -1
printf 'loss-copy='; grep -aF 'Explique por que a visita' /opt/abr-crm-aster/current/dist/public/assets/index-Du5dNePX.js >/dev/null; echo $?
printf 'route-stop-copy='; grep -aF 'parada da rota' /opt/abr-crm-aster/current/dist/public/assets/index-Du5dNePX.js >/dev/null; echo $?
printf 'index='; psql "$DATABASE_URL" -tAc "SELECT count(*) FROM pg_indexes WHERE indexname='crm_opportunities_route_stop_unique'"
printf 'visits-auth='; curl -sS -o /dev/null -w '%{http_code}\n' https://grupoabr.agenciaverticale.com.br/api/radar/visits
printf 'photo-auth='; curl -sS -o /dev/null -w '%{http_code}\n' https://grupoabr.agenciaverticale.com.br/api/radar/visits/11111111-1111-4111-8111-111111111111/photo
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
DO $$
DECLARE
  organization uuid; contact uuid; pipeline uuid; stage uuid; route uuid; stop uuid; opportunity uuid; visit uuid;
BEGIN
  SELECT id INTO organization FROM organizations ORDER BY created_at LIMIT 1;
  SELECT id INTO contact FROM contacts WHERE organization_id=organization ORDER BY created_at LIMIT 1;
  SELECT id INTO pipeline FROM crm_pipelines WHERE kind='lead' ORDER BY created_at LIMIT 1;
  SELECT id INTO stage FROM crm_pipeline_stages WHERE pipeline_id=pipeline ORDER BY position LIMIT 1;
  INSERT INTO radar_routes(organization_id,name,route_date,seller_name,status) VALUES(organization,'VALIDATION-ROLLBACK',current_date,'validation','ready') RETURNING id INTO route;
  INSERT INTO radar_route_stops(route_id,contact_id,sequence_number) VALUES(route,contact,1) RETURNING id INTO stop;
  INSERT INTO crm_opportunities(contact_id,pipeline_id,stage_id,title,source,route_stop_id) VALUES(contact,pipeline,stage,'VALIDATION-ROLLBACK','radar_route',stop) RETURNING id INTO opportunity;
  INSERT INTO radar_visits(contact_id,route_id,route_stop_id,opportunity_id,seller_name,result,sale_outcome,loss_reason)
    VALUES(contact,route,stop,opportunity,'validation','Venda perdida','lost','Validacao em transacao revertida') RETURNING id INTO visit;
  IF visit IS NULL OR opportunity IS NULL THEN RAISE EXCEPTION 'route/lead/visit validation failed'; END IF;
END $$;
ROLLBACK;
SQL
journalctl -u abr-crm-aster.service -n 12 --no-pager
