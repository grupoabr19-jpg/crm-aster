#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
cd /opt/evolution-api
rm -rf prisma/migrations
cp -r prisma/postgresql-migrations prisma/migrations
npx prisma migrate deploy --schema ./prisma/postgresql-schema.prisma
