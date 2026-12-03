#!/usr/bin/env bash
set -euo pipefail
sudo sed -i -E 's#^CACHE_REDIS_URI=.*#CACHE_REDIS_URI=redis://127.0.0.1:6379#' /opt/evolution-api/.env
sudo systemctl restart evolution-api
