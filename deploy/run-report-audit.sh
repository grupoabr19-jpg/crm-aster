#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
cd /opt/abr-crm-aster
/usr/local/bin/node check-reports-db.cjs
