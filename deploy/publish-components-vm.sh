#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/abr-crm-aster
service=abr-crm-aster.service
backend_archive=$1
frontend_archive=$2
release_name=$3
backend_checksum=$4
frontend_checksum=$5
expected_asset=$6
domain=https://grupoabr.agenciaverticale.com.br
[[ $release_name =~ ^[a-zA-Z0-9-]+$ ]]
[[ $expected_asset =~ ^index-[a-zA-Z0-9_-]+\.js$ ]]
[[ -L $root/current ]]
previous=$(readlink -f "$root/current")
[[ $previous == "$root/releases/"* && -f $previous/index.cjs ]]
release="$root/releases/$release_name"
printf '%s  %s\n' "$backend_checksum" "$backend_archive" | sha256sum -c -
printf '%s  %s\n' "$frontend_checksum" "$frontend_archive" | sha256sum -c -
mkdir -- "$release"
unzip -q "$backend_archive" -d "$release"
mkdir -p "$release/dist/public"
unzip -q "$frontend_archive" -d "$release/dist/public"
/usr/local/bin/node --check "$release/index.cjs"
test -f "$release/dist/public/assets/$expected_asset"
switch_release(){ local pointer="$root/.current-$release_name-$$"; ln -s "$1" "$pointer"; mv -Tf "$pointer" "$root/current"; }
rollback(){ if [[ $(readlink -f "$root/current") == "$release" ]]; then switch_release "$previous"; sudo -n systemctl restart "$service"; printf 'Rollback: %s\n' "$previous" >&2; fi; }
trap rollback EXIT
switch_release "$release"
sudo -n systemctl restart "$service"
for attempt in {1..20}; do
  if systemctl is-active --quiet "$service" &&
    curl -fsS --max-time 20 "$domain/api/health" | grep -Fq '"status":"ok"' &&
    curl -fsS --max-time 4 "$domain/" | grep -Fq "$expected_asset" &&
    [[ $(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "$domain/api/radar/dashboard") == 401 ]]; then
    trap - EXIT
    printf 'Frontend e backend publicados separadamente: %s\nRollback: %s\nBundle: %s\n' "$release" "$previous" "$expected_asset"
    exit 0
  fi
  sleep 1
done
exit 1
