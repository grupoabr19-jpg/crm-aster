#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/abr-crm-aster
release=access-credentials-20261202-1745
previous=manual-cards-only-20261202-1705
backend_archive="$root/$release-backend.zip"
frontend_archive="$root/$release-frontend.zip"
backend_bundle="/tmp/$release-$$.cjs"
frontend_bundle="/tmp/$release-$$.js"
backend_checksum=07D40989E7A37B1E15D00101F74E66E9F534D4F2F006CD4A0A8CF53D54B8CF84
frontend_checksum=3CA7A1F018A565DE4EF373C83560BC41B846EDCAB78A9E2FCB745A6F5956D050
expected_asset=index-LUV93XYq.js
expected_css=index-fiuMbznx.css
domain=https://grupoabr.agenciaverticale.com.br

cleanup() {
  rm -f -- "$backend_archive" "$frontend_archive" "$backend_bundle" "$frontend_bundle"
}
trap cleanup EXIT

[[ $(readlink -f "$root/current") == "$root/releases/$previous" ]]
test ! -e "$root/releases/$release"
printf '%s  %s\n' "$backend_checksum" "$backend_archive" | sha256sum -c -
printf '%s  %s\n' "$frontend_checksum" "$frontend_archive" | sha256sum -c -
unzip -tq "$backend_archive"
unzip -tq "$frontend_archive"
unzip -p "$backend_archive" index.cjs > "$backend_bundle"
unzip -p "$frontend_archive" "assets/$expected_asset" > "$frontend_bundle"
insert_count=$(grep -aFc 'INSERT INTO crm_opportunities' "$backend_bundle")
test "$insert_count" = 2
! grep -aFq 'rfb_discovery' "$backend_bundle"
grep -aFq 'DuplicateUserEmailError' "$backend_bundle"
grep -aFq 'Credenciais de acesso' "$frontend_bundle"

bash "$root/publish-components-vm.sh" \
  "$backend_archive" \
  "$frontend_archive" \
  "$release" \
  "$backend_checksum" \
  "$frontend_checksum" \
  "$expected_asset"

test "$(readlink -f "$root/current")" = "$root/releases/$release"
test -f "$root/current/dist/public/assets/$expected_css"
curl -fsS --max-time 20 "$domain/api/health"
printf 'Credenciais de acesso publicadas: %s\n' "$release"
