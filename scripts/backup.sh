#!/usr/bin/env bash
# Backup PostgreSQL and Redis for the VocalHive Compose stack.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

PG_USER="${POSTGRES_USER:-vocalhive}"
PG_DB="${POSTGRES_DB:-vocalhive}"
REDIS_PASSWORD="${REDIS_PASSWORD:-replace-with-generated-password}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups

echo "Backing up PostgreSQL database ${PG_DB}..."
docker compose exec -T postgres pg_dump -U "${PG_USER}" -d "${PG_DB}" --format=custom --no-owner > "backups/postgres-${STAMP}.dump"

echo "Backing up Redis append-only data..."
docker run --rm \
  -v vocalhive_redis_data:/data \
  -v "$PWD/backups":/backup \
  alpine tar czf "/backup/redis-${STAMP}.tar.gz" -C /data .

echo "Backups written:"
ls -lh "backups/postgres-${STAMP}.dump" "backups/redis-${STAMP}.tar.gz"
