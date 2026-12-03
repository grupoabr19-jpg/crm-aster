set -euo pipefail
cd /opt/abr-crm-aster
mkdir -p import-validation
unzip -oq import-validation.zip -d import-validation
set -a
source /opt/abr-crm-aster/.env
set +a
cd import-validation
/usr/local/bin/node check.cjs
