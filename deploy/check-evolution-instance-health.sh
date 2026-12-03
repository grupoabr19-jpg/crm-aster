#!/usr/bin/env bash
set -euo pipefail

set -a
source /opt/abr-crm-aster/.env
set +a

if [[ -z ${EVOLUTION_API_URL:-} || -z ${EVOLUTION_API_KEY:-} ]]; then
  echo 'EVOLUTION_API_URL or EVOLUTION_API_KEY is missing.' >&2
  exit 1
fi

instance=${EVOLUTION_INSTANCE_NAME:-evolution}
evolution_env=/opt/evolution-api/.env
response_file=$(mktemp /tmp/evolution-health.XXXXXX)
trap 'rm -f -- "$response_file"' EXIT

server_url=$(awk -F= '$1 == "SERVER_URL" { print substr($0, index($0, "=") + 1); exit }' "$evolution_env")
authentication_key=$(awk -F= '$1 == "AUTHENTICATION_API_KEY" { print substr($0, index($0, "=") + 1); exit }' "$evolution_env")
cors_origin=$(awk -F= '$1 == "CORS_ORIGIN" { print substr($0, index($0, "=") + 1); exit }' "$evolution_env")
crm_origin=$(printf '%s\n' "$EVOLUTION_API_URL" | sed -E 's#^(https?://[^/]+).*#\1#')
public_origin=$(printf '%s\n' "$server_url" | sed -E 's#^(https?://[^/]+).*#\1#')
if [[ -z $authentication_key || $authentication_key != "$EVOLUTION_API_KEY" ]]; then
  echo 'CRM and Evolution API keys do not match.' >&2
  exit 1
fi

check_base() {
  local label=$1 base=${2%/} result status latency state
  result=$(curl -sS --max-time 20 \
    -o "$response_file" \
    -w $'\n%{http_code} %{time_total}' \
    -H "apikey: $EVOLUTION_API_KEY" \
    -H 'origin: https://grupoabr.agenciaverticale.com.br' \
    "$base/instance/connectionState/$instance")
  status=${result##*$'\n'}
  latency=${status#* }
  status=${status%% *}
  if [[ $status != 200 ]]; then
    printf '%s endpoint: HTTP %s\n' "$label" "$status" >&2
    return 1
  fi
  state=$(python3 -c 'import json,sys; data=json.load(open(sys.argv[1])); print((data.get("instance") or {}).get("state") or data.get("state") or "unknown")' "$response_file")
  printf '%s endpoint: HTTP %s, %ss, instance "%s": %s\n' \
    "$label" "$status" "$latency" "$instance" "$state"
}

check_base 'CRM internal base' "$EVOLUTION_API_URL"
check_base 'Public SERVER_URL' "$server_url"
printf 'CRM origin: %s; public origin: %s; Evolution CORS_ORIGIN: %s\n' \
  "$crm_origin" "$public_origin" "$cors_origin"
