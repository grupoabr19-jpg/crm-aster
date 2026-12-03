#!/usr/bin/env bash
set -euo pipefail
current=/opt/abr-crm-aster/current
test "$(readlink -f "$current")" = '/opt/abr-crm-aster/releases/radar-map-markers-20261130-0812'
bundle="$current/dist/public/assets/index-xhp9FV6I.js"
grep -aF 'Cliente ativo' "$bundle" >/dev/null
grep -aF 'Cliente inativo' "$bundle" >/dev/null
grep -aF 'Novo prospect' "$bundle" >/dev/null
grep -aF 'Cidade-polo' "$bundle" >/dev/null
grep -aF 'Cidade no entorno' "$bundle" >/dev/null
! grep -aF 'Ativo comprovado' "$bundle" >/dev/null
! grep -aF 'Sem classificação</span>' "$bundle" >/dev/null
! grep -aF "NOT \$2::boolean OR coalesce(raw_data->'geocoding'->>'accuracy'" "$current/index.cjs" >/dev/null
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -P pager=off -c "SELECT CASE WHEN status='inactive' OR inactive_since IS NOT NULL THEN 'Cliente inativo' WHEN status='active' THEN 'Cliente ativo' ELSE 'Outro' END legenda,count(*) FROM contacts WHERE status<>'prospect' GROUP BY 1 ORDER BY 1;"
curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health
printf '\nMapa e legenda validados no bundle ativo.\n'
