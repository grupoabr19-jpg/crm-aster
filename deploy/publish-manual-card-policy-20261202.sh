#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/abr-crm-aster
service=abr-crm-aster.service
worker_service=abr-crm-prospect-discovery.service
worker_timer=abr-crm-prospect-discovery.timer
release=manual-cards-only-20261202-1705
previous_release=pipeline-branding-20261202-1555
backend_archive="$root/$release-backend.zip"
frontend_archive="$root/$release-frontend.zip"
worker_upload="$root/crm_prospect_discovery.py"
backend_checksum=A65706D44A0D124DA1C638F3E81C47C8E3364B65F1422B421EC5FB6852192DE0
frontend_checksum=1A656AD6A37CBE64080E0F4DD4213413D530E291243C7743B3E4A59144224C2D
worker_checksum=C3348B471587424924B28BCDB16EA3B396CBFC101D83805DAC4C48D2D9A4072E
expected_asset=index-B41Z9pl4.js
expected_css=index-C6rOVKd7.css
domain=https://grupoabr.agenciaverticale.com.br
timer_was_active=0
app_stopped=0

cleanup() {
  local status=$?
  if [[ $app_stopped == 1 ]]; then
    sudo -n systemctl start "$service" || true
  fi
  if [[ $timer_was_active == 1 ]] && ! systemctl is-active --quiet "$worker_timer"; then
    sudo -n systemctl start "$worker_timer" || true
  fi
  rm -f -- "$backend_archive" "$frontend_archive"
  exit "$status"
}
trap cleanup EXIT

[[ $(readlink -f "$root/current") == "$root/releases/$previous_release" ]]
[[ -L $root/current ]]
test ! -e "$root/releases/$release"
systemctl is-active --quiet "$service"
if systemctl is-active --quiet "$worker_timer"; then
  timer_was_active=1
  sudo -n systemctl stop "$worker_timer"
fi
if systemctl is-active --quiet "$worker_service"; then
  sudo -n systemctl stop "$worker_service"
fi
! systemctl is-active --quiet "$worker_service"

printf '%s  %s\n' "$backend_checksum" "$backend_archive" | sha256sum -c -
printf '%s  %s\n' "$frontend_checksum" "$frontend_archive" | sha256sum -c -
printf '%s  %s\n' "$worker_checksum" "$worker_upload" | sha256sum -c -
unzip -tq "$backend_archive"
unzip -tq "$frontend_archive"
/usr/local/bin/node --check "$root/current/index.cjs"
"$root/prospect-discovery/.venv/bin/python" -c \
  'from pathlib import Path; compile(Path("/opt/abr-crm-aster/crm_prospect_discovery.py").read_text(), "crm_prospect_discovery.py", "exec")'
if grep -Fq 'INSERT INTO crm_opportunities' "$worker_upload"; then
  echo 'Prospect worker still creates opportunity cards.' >&2
  exit 1
fi

set -a
source "$root/.env"
set +a
database_bytes=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -c 'SELECT pg_database_size(current_database())')
available_bytes=$(df -PB1 "$root" | awk 'NR==2 {print $4}')
if (( available_bytes < database_bytes + 1073741824 )); then
  echo 'Insufficient free space for a verified database backup.' >&2
  exit 1
fi
backup="$root/backups/daily/crm-pre-$release-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump "$DATABASE_URL" --format=custom --file="$backup"
test -s "$backup"
pg_restore --list "$backup" >/dev/null
sha256sum "$backup"
printf 'verified_backup=%s bytes=%s\n' "$backup" "$(stat -c %s "$backup")"

worker_target="$root/prospect-discovery/scripts/crm_prospect_discovery.py"
install -m 0600 "$worker_upload" "$worker_target"
"$root/prospect-discovery/.venv/bin/python" -c \
  'from pathlib import Path; compile(Path("/opt/abr-crm-aster/prospect-discovery/scripts/crm_prospect_discovery.py").read_text(), "crm_prospect_discovery.py", "exec")'

bash "$root/publish-components-vm.sh" \
  "$backend_archive" \
  "$frontend_archive" \
  "$release" \
  "$backend_checksum" \
  "$frontend_checksum" \
  "$expected_asset"

test "$(readlink -f "$root/current")" = "$root/releases/$release"
test -f "$root/current/dist/public/assets/$expected_css"
test -f "$root/current/dist/public/branding/logo-laranja.png"
grep -aFq 'Para acompanhar no funil' "$root/current/dist/public/assets/$expected_asset"
insert_count=$(grep -aFc 'INSERT INTO crm_opportunities' "$root/current/index.cjs")
test "$insert_count" = 2
! grep -aFq 'rfb_discovery' "$root/current/index.cjs"
sudo -n systemctl stop "$service"
app_stopped=1
! systemctl is-active --quiet "$service"
contacts_before=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM contacts')
pre_delete=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -F '|' -c \
  'SELECT (SELECT count(*) FROM crm_conversations),(SELECT count(*) FROM crm_messages),(SELECT count(*) FROM crm_opportunities)')
printf 'pre_delete conversations|messages|cards=%s\n' "$pre_delete"
dependent_records=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -F '|' -c \
  'SELECT (SELECT count(*) FROM crm_quotes q JOIN crm_opportunities o ON o.id=q.opportunity_id),(SELECT count(*) FROM crm_orders x JOIN crm_opportunities o ON o.id=x.opportunity_id),(SELECT count(*) FROM crm_tasks t JOIN crm_opportunities o ON o.id=t.opportunity_id),(SELECT count(*) FROM radar_visits v JOIN crm_opportunities o ON o.id=v.opportunity_id),(SELECT count(*) FROM crm_followups f JOIN crm_opportunities o ON o.id=f.opportunity_id)')
[[ $dependent_records == '0|0|0|0|0' ]]
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
BEGIN;
LOCK TABLE crm_conversations IN ACCESS EXCLUSIVE MODE;
LOCK TABLE crm_messages IN ACCESS EXCLUSIVE MODE;
LOCK TABLE crm_opportunities IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM crm_quotes q JOIN crm_opportunities o ON o.id=q.opportunity_id)
     OR EXISTS (SELECT 1 FROM crm_orders x JOIN crm_opportunities o ON o.id=x.opportunity_id)
     OR EXISTS (SELECT 1 FROM crm_tasks t JOIN crm_opportunities o ON o.id=t.opportunity_id)
     OR EXISTS (SELECT 1 FROM radar_visits v JOIN crm_opportunities o ON o.id=v.opportunity_id)
     OR EXISTS (SELECT 1 FROM crm_followups f JOIN crm_opportunities o ON o.id=f.opportunity_id) THEN
    RAISE EXCEPTION 'Opportunity cards gained dependent business records; refusing cleanup.';
  END IF;
END $$;
DELETE FROM crm_messages;
DELETE FROM crm_conversations;
DELETE FROM crm_opportunities;
COMMIT;
SQL
remaining=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -F '|' \
  -c 'SELECT (SELECT count(*) FROM crm_conversations),(SELECT count(*) FROM crm_messages),(SELECT count(*) FROM crm_opportunities)')
[[ $remaining == '0|0|0' ]]
contacts_after=$(psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM contacts')
[[ $contacts_after == "$contacts_before" ]]
printf 'contacts_preserved=%s\n' "$contacts_after"

if [[ $timer_was_active == 1 ]]; then
  sudo -n systemctl start "$worker_timer"
  systemctl is-active --quiet "$worker_timer"
fi

sudo -n systemctl start "$service"
app_stopped=0
health=
for attempt in {1..20}; do
  health=$(curl -fsS --max-time 20 "$domain/api/health" 2>/dev/null || true)
  if systemctl is-active --quiet "$service" &&
    grep -Fq '"status":"ok"' <<<"$health" &&
    grep -Fq '"database":{"status":"ok"' <<<"$health" &&
    grep -Fq '"evolution":{"status":"ok"' <<<"$health" &&
    curl -fsS --max-time 4 "$domain/" | grep -Fq "$expected_asset" &&
    curl -fsS --max-time 4 "$domain/branding/logo-laranja.png" -o /dev/null; then
    break
  fi
  sleep 1
done
grep -Fq '"status":"ok"' <<<"$health"
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f "$root/current")" = "$root/releases/$release"
printf 'Publicação e limpeza concluídas: %s\n' "$release"
printf 'Backend preserva somente criação manual/no funil e explícita/a partir de conversa.\n'
printf 'Worker de prospecção não cria cards; conversas, mensagens e oportunidades foram removidas.\n'
printf '%s\n' "$health"
