#!/usr/bin/env bash
set -euo pipefail
PG_HBA=/var/lib/pgsql/data/pg_hba.conf
sudo sed -i -E 's#^(host[[:space:]]+all[[:space:]]+all[[:space:]]+127\.0\.0\.1/32[[:space:]]+).*#\1trust#; s#^(host[[:space:]]+all[[:space:]]+all[[:space:]]+::1/128[[:space:]]+).*#\1trust#' "$PG_HBA"
sudo systemctl reload postgresql
