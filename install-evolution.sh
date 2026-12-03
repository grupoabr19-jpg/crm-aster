#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
cd /opt/evolution-api
/usr/local/bin/npm ci --legacy-peer-deps --no-audit --no-fund
/usr/local/bin/npx prisma generate --schema ./prisma/postgresql-schema.prisma
NODE_OPTIONS=--max-old-space-size=4096 /usr/local/bin/npm run build
rm -rf ./prisma/migrations
cp -r ./prisma/postgresql-migrations ./prisma/migrations
/usr/local/bin/npx prisma migrate deploy --schema ./prisma/postgresql-schema.prisma
