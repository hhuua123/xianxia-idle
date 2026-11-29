#!/bin/sh
set -eu
# Set RUN_MIGRATIONS=false only when migrations are managed separately.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  pnpm --filter @xianxia/server exec prisma migrate deploy
fi
exec "$@"
