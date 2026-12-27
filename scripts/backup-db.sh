#!/usr/bin/env bash
# REQ-PLT-006 daily logical backup. Keeps 7 days. Do not commit backup files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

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

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/jjobb_${STAMP}.sql"

DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-graduate_network}"

dump_ok=0
if command -v docker >/dev/null 2>&1 && docker compose ps --status running postgres 2>/dev/null | grep -q .; then
  docker compose exec -T postgres pg_dump -U "$DB_USER" "$DB_NAME" > "$OUT"
  dump_ok=1
elif command -v pg_dump >/dev/null 2>&1; then
  PGPASSWORD="${DB_PASSWORD:-postgres}" pg_dump \
    -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" \
    -U "$DB_USER" -d "$DB_NAME" > "$OUT"
  dump_ok=1
else
  NODE_BIN="${NODE_BIN:-}"
  if [[ -z "$NODE_BIN" ]]; then
    if command -v node >/dev/null 2>&1; then
      NODE_BIN="$(command -v node)"
    elif [[ -x "$HOME/.local/node/bin/node" ]]; then
      NODE_BIN="$HOME/.local/node/bin/node"
    fi
  fi
  if [[ -n "$NODE_BIN" ]]; then
    (cd "$ROOT/backend" && "$NODE_BIN" scripts/dump-db.js "$OUT")
    dump_ok=1
  fi
fi

if [[ "$dump_ok" -ne 1 ]]; then
  echo "ERROR: backup unavailable (need docker postgres, pg_dump, or Node)" >&2
  exit 1
fi

# prune older than retention
if command -v find >/dev/null 2>&1; then
  find "$BACKUP_DIR" -name 'jjobb_*.sql' -type f -mtime +"$RETENTION_DAYS" -delete
fi

echo "Backup written: $OUT"
echo "Retention: ${RETENTION_DAYS} days in $BACKUP_DIR"
