#!/usr/bin/env bash
set -euo pipefail
grep -E '^(CACHE_REDIS_URI|CACHE_REDIS_ENABLED|DATABASE_CONNECTION_URI|SERVER_PORT)' /opt/evolution-api/.env | sed -E 's#(://[^:]+:)[^@]+@#\1***@#'
