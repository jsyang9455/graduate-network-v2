#!/usr/bin/env bash
# REQ-PLT-006 restore from a 7-day backup file.
# Usage: ./scripts/restore-db.sh backups/jjobb_YYYYMMDD_HHMMSS.sql
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FILE="${1:-}"
if [[ -z "$FILE" || ! -f "$FILE" ]]; then
  echo "Usage: $0 <backup.sql>" >&2
  echo "Available:" >&2
  ls -1t "$ROOT/backups"/jjobb_*.sql 2>/dev/null || true
  exit 1
fi

if [[ -f .env ]]; then
  set -a
  # shellcheck source=/dev/null
  source .env
  set +a
elif [[ -f backend/.env ]]; then
  set -a
  # shellcheck source=/dev/null
  source backend/.env
  set +a
fi

DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-graduate_network}"

echo "Restoring $FILE into $DB_NAME (this replaces current data)."
if command -v docker >/dev/null 2>&1 && docker compose ps --status running postgres 2>/dev/null | grep -q .; then
  docker compose exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();"
  docker compose exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS ${DB_NAME};"
  docker compose exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "CREATE DATABASE ${DB_NAME};"
  docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 < "$FILE"
elif command -v psql >/dev/null 2>&1 && command -v dropdb >/dev/null 2>&1 && command -v createdb >/dev/null 2>&1; then
  PGPASSWORD="${DB_PASSWORD:-postgres}" psql -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" \
    -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();"
  PGPASSWORD="${DB_PASSWORD:-postgres}" dropdb -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" -U "$DB_USER" --if-exists "$DB_NAME"
  PGPASSWORD="${DB_PASSWORD:-postgres}" createdb -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" -U "$DB_USER" "$DB_NAME"
  PGPASSWORD="${DB_PASSWORD:-postgres}" psql -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" \
    -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 < "$FILE"
else
  NODE_BIN="${NODE_BIN:-}"
  if [[ -z "$NODE_BIN" ]]; then
    if command -v node >/dev/null 2>&1; then
      NODE_BIN="$(command -v node)"
    elif [[ -x "$HOME/.local/node/bin/node" ]]; then
      NODE_BIN="$HOME/.local/node/bin/node"
    fi
  fi
  if [[ -z "$NODE_BIN" ]]; then
    echo "ERROR: restore unavailable (need docker postgres, psql, or Node)" >&2
    exit 1
  fi
  ABS_FILE="$(cd "$(dirname "$FILE")" && pwd)/$(basename "$FILE")"
  (cd "$ROOT/backend" && "$NODE_BIN" scripts/restore-db.js "$ABS_FILE")
fi

echo "Restore complete. Restart backend if it is running."
