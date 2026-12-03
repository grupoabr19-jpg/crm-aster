#!/usr/bin/env bash
set -euo pipefail

bash /opt/abr-crm-aster/publish-components-vm.sh \
  /opt/abr-crm-aster/production-final-20261130-0800-backend.zip \
  /opt/abr-crm-aster/production-final-20261130-0800-frontend.zip \
  production-final-20261130-0800 \
  d2438576fb081f46018f4bcdfcc97c0248a87a8e9a1de5f631ee3e499fc06a66 \
  16841ae01466673f71a5ae7fabefb979189a842fe2715539737d40cc5e3ae300 \
  index-CHYovOds.js

health=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"status":"ok"' <<<"$health"
grep -Fq '"database":{"status":"ok"' <<<"$health"
grep -Fq '"evolution":{"status":"ok"' <<<"$health"
test "$(readlink -f /opt/abr-crm-aster/current)" = "/opt/abr-crm-aster/releases/production-final-20261130-0800"
systemctl is-active --quiet abr-crm-aster.service

since=$(date -u '+%Y-%m-%d %H:%M:%S')
status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  https://grupoabr.agenciaverticale.com.br/api/radar/dashboard)
test "$status" = 401
trpc_status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  'https://grupoabr.agenciaverticale.com.br/api/trpc/commercial.pipeline?input=%7B%22json%22%3Anull%7D')
test "$trpc_status" = 401
curl -fsS -X POST -H 'content-type: application/json' --data '{"json":null}' \
  https://grupoabr.agenciaverticale.com.br/api/trpc/auth.logout >/dev/null
sleep 2

recent=$(journalctl -u abr-crm-aster.service --since "$since" --no-pager)
! grep -Fq 'option maxAge is deprecated' <<<"$recent"
! grep -Fq '"level":"error","event":"trpc.request_failed"' <<<"$recent"
grep -Fq '"level":"warn","event":"trpc.request_failed"' <<<"$recent"

printf '%s\nRelease ativa: %s\nStatus protegido: %s / tRPC %s\nLogs esperados classificados como warn.\n' \
  "$health" "$(readlink -f /opt/abr-crm-aster/current)" "$status" "$trpc_status"
