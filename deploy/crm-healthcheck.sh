#!/usr/bin/env bash
set -euo pipefail
body=$(curl -fsS --max-time 20 https://grupoabr.agenciaverticale.com.br/api/health)
grep -Fq '"status":"ok"' <<<"$body"
grep -Fq '"database":{"status":"ok"' <<<"$body"
printf '%s\n' "$body"
