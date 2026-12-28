#!/usr/bin/env bash
# VocalHive installer for Linux, macOS and Git Bash on Windows.
# Usage: bash scripts/install.sh [--dev|--prod] [--force] [--help]
set -euo pipefail

MODE="prod"
FORCE="0"

usage() {
  cat <<'EOF'
Usage: scripts/install.sh [--dev|--prod] [--force]

  --dev     Start only postgres, redis, minio and mailpit (local development).
  --prod    Start the full production Compose stack (default).
  --force   Regenerate .env secrets, even when .env already exists.
  --help    Show this help.

The installer is safe to re-run. It never resets data.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dev) MODE="dev" ;;
    --prod) MODE="prod" ;;
    --force) FORCE="1" ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

require_tool() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required tool: $1. Install it and run the installer again."
}

require_tool node
NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge 22 ] || fail "Node.js 22 or newer is required (found $(node --version 2>/dev/null || echo unknown))."

require_tool pnpm
PNPM_MAJOR="$(pnpm --version 2>/dev/null | cut -d. -f1 || echo 0)"
[ "${PNPM_MAJOR:-0}" -ge 9 ] || fail "pnpm 9 or newer is required (found $(pnpm --version 2>/dev/null || echo unknown))."

require_tool docker
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required (the 'docker compose' command failed)."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

ENV_EXISTED="0"
if [ -f .env ]; then ENV_EXISTED="1"; fi
APPLY_FORCE_AFTER="0"

if [ "$ENV_EXISTED" = "0" ] || [ "$FORCE" != "1" ]; then
  node scripts/setup-env.mjs --quiet
else
  # Defer --force until after the installed check so a completed system is never modified.
  APPLY_FORCE_AFTER="1"
fi

COMPOSE_ARGS=()
COMPOSE_FILE_ARGS=()
if [ "$MODE" = "dev" ]; then
  COMPOSE_ARGS=(-f docker-compose.dev.yml)
  COMPOSE_FILE_ARGS=(--file docker-compose.dev.yml)
  echo "Starting development infrastructure (postgres, redis, minio, mailpit)..."
else
  echo "Starting the production Compose stack..."
fi

docker compose "${COMPOSE_ARGS[@]}" up -d
node scripts/wait-for-health.mjs "${COMPOSE_FILE_ARGS[@]}"

get_env() {
  local key="$1"
  grep -E "^${key}=" .env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true
}

WEB_URL="$(get_env WEB_URL)"
WEB_URL="${WEB_URL:-http://localhost:3000}"
WEB_URL="${WEB_URL%/}"
SETUP_TOKEN="$(get_env SETUP_TOKEN)"

# Read installed flag from PostgreSQL. Missing table (fresh install) means not installed.
INSTALLED="$(docker compose "${COMPOSE_ARGS[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT value FROM app_settings WHERE key = '"'"'installed'"'"' LIMIT 1;"' 2>/dev/null | tr -d '[:space:]' || true)"

if [ "$INSTALLED" = "true" ]; then
  if [ "$APPLY_FORCE_AFTER" = "1" ]; then
    echo "Installation is already complete. --force did not change .env."
  fi
  echo "Already installed."
  echo "Login: ${WEB_URL}/login"
  exit 0
fi

if [ "$APPLY_FORCE_AFTER" = "1" ]; then
  echo "Regenerating .env secrets (--force)..."
  node scripts/setup-env.mjs --quiet --force
  echo "Warning: --force changes database and Redis passwords in .env; an existing PostgreSQL data volume keeps its old password."
  docker compose "${COMPOSE_ARGS[@]}" up -d
  node scripts/wait-for-health.mjs "${COMPOSE_FILE_ARGS[@]}"
  WEB_URL="$(get_env WEB_URL)"
  WEB_URL="${WEB_URL:-http://localhost:3000}"
  WEB_URL="${WEB_URL%/}"
  SETUP_TOKEN="$(get_env SETUP_TOKEN)"
fi

if [ -z "$SETUP_TOKEN" ] || case "$SETUP_TOKEN" in replace-with*) true ;; *) false ;; esac; then
  fail "SETUP_TOKEN is missing or still a placeholder in .env. Run: node scripts/setup-env.mjs --force"
fi

HTTP_PORT="$(get_env HTTP_PORT)"
echo ""
echo "VocalHive is ready for installation."
echo "Setup token: ${SETUP_TOKEN}  (also written to .setup-token with mode 0600)"
WIZARD_URL="${WEB_URL}/setup?token=${SETUP_TOKEN}"
if [ "$MODE" = "prod" ] && [ -n "$HTTP_PORT" ] && [ "$HTTP_PORT" != "80" ] && [ "$HTTP_PORT" != "3000" ]; then
  echo "Production web edge port: ${HTTP_PORT} (if WEB_URL differs, use that host and port)."
fi
echo "Open the Installation Wizard: ${WIZARD_URL}"
echo ""
echo "Next steps:"
if [ "$MODE" = "dev" ]; then
  echo "  1. Start the API and web app locally with: pnpm dev"
  echo "  2. Open the wizard URL above and complete the 9 setup steps."
else
  echo "  1. Open the wizard URL above and complete the 9 setup steps."
fi
echo "  2. In step 3, run the database migrations."
echo "  3. In step 6, create the first Super Admin account."
echo "  4. After step 9, sign in at ${WEB_URL}/login and remove .setup-token from the host."
