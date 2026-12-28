#!/usr/bin/env bash
# Restore a PostgreSQL custom-format dump into a named database.
# Usage: ./scripts/restore.sh backups/postgres-<timestamp>.dump [target_database]
# The target database is created when missing. Never restore over production without a fresh backup.
set -euo pipefail
cd "$(dirname "$0")/.."

DUMP="${1:-}"
TARGET_DB="${2:-}"
if [[ -z "${DUMP}" || -z "${TARGET_DB}" ]]; then
  echo "Usage: ./scripts/restore.sh backups/postgres-<timestamp>.dump <target_database>" >&2
  exit 1
fi
if [[ ! -f "${DUMP}" ]]; then
  echo "Dump file not found: ${DUMP}" >&2
  exit 1
fi
if [[ ! "${TARGET_DB}" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "Target database name may contain only letters, numbers and underscores." >&2
  exit 1
fi

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

PG_USER="${POSTGRES_USER:-vocalhive}"

echo "Checking dump with pg_restore --list..."
docker compose exec -T postgres pg_restore --list < "${DUMP}" > /dev/null 2>&1 || {
  echo "Could not read dump in the postgres service. Check that Docker Compose is running and the dump matches this stack." >&2
  exit 1
}

echo "Creating database ${TARGET_DB} if needed..."
docker compose exec -T postgres createdb -U "${PG_USER}" "${TARGET_DB}" 2>/dev/null || true

echo "Restoring into ${TARGET_DB}..."
docker compose exec -T postgres pg_restore -U "${PG_USER}" -d "${TARGET_DB}" --clean --if-exists --no-owner < "${DUMP}"

echo "Restore complete. Verify with:"
echo "  docker compose exec postgres psql -U ${PG_USER} -d ${TARGET_DB} -c \"select count(*) from users;\""
