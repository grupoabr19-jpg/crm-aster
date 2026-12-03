#!/usr/bin/env bash
set -euo pipefail
root=/opt/abr-crm-aster/discovery-work
test "$(readlink -f "$root")" = "$root"
! systemctl is-active --quiet abr-crm-prospect-discovery.service
while IFS= read -r -d '' directory; do
  resolved=$(readlink -f "$directory")
  [[ $resolved == "$root"/crm-rfb-* ]]
  rm -rf -- "$resolved"
  printf 'Removido temporario interrompido: %s\n' "$resolved"
done < <(find "$root" -mindepth 1 -maxdepth 1 -type d -name 'crm-rfb-*' -print0)
set -a; source /opt/abr-crm-aster/.env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  "UPDATE radar_prospect_discovery_runs SET status='failed',completed_at=now(),error_message='Interrompido para atualizar geocodificacao por endereco.' WHERE status='running';"
df -h "$root"
