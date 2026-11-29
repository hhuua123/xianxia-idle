#!/usr/bin/env bash
set -euo pipefail
umask 077
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
mkdir -p "$BACKUP_DIR"
# Prevent overlapping cron runs from racing retention or dumping twice.
LOCK_DIR="$BACKUP_DIR/.backup.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo 'Backup already running (remove .backup.lock only after checking the old process).' >&2
  exit 1
fi
TEMP_FILE=''
cleanup() {
  if [[ -n "$TEMP_FILE" ]]; then rm -f -- "$TEMP_FILE"; fi
  rmdir "$LOCK_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
FINAL_FILE="$BACKUP_DIR/xianxia-$(date -u +%Y%m%dT%H%M%SZ)-$$.sql.gz"
TEMP_FILE="$FINAL_FILE.partial"
docker compose --env-file "$ENV_FILE" -f "$ROOT_DIR/docker/docker-compose.yml" exec -T postgres \
  sh -c 'exec pg_dump --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  | gzip -c > "$TEMP_FILE"
gzip -t "$TEMP_FILE"
mv -- "$TEMP_FILE" "$FINAL_FILE"
TEMP_FILE=''
# Only prune our own successful dumps, and only after the new dump completes.
shopt -s nullglob
FILES=("$BACKUP_DIR"/xianxia-*.sql.gz)
if (( ${#FILES[@]} > 7 )); then
  rm -- "${FILES[@]:0:${#FILES[@]}-7}"
fi
printf 'Saved %s (retaining latest 7 dumps)\n' "$FINAL_FILE"
