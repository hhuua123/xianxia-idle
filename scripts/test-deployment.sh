#!/usr/bin/env bash
# CI-only smoke test: run against a fresh disposable Compose deployment.
set -euo pipefail
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
BASE_URL="${TEST_BASE_URL:-http://127.0.0.1}"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TEST_DIR"' EXIT
curl --fail --silent "$BASE_URL/health" | jq -e '.status == "ok"'
curl --fail --silent "$BASE_URL/a-client-side-route" | grep -q '<div id="root"></div>'
ASSET_PATH=$(curl --fail --silent "$BASE_URL/" | sed -n 's/.*src="\([^"]*\.js\)".*/\1/p')
curl --fail --silent --head "$BASE_URL$ASSET_PATH" | grep -i 'cache-control:.*max-age'
[[ "$(curl --silent -o /dev/null -w '%{http_code}' "$BASE_URL/assets/missing.png")" = 404 ]]
curl --fail --silent -X OPTIONS "$BASE_URL/api/sync" \
  -H 'Origin: tauri://localhost' -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type' -D "$TEST_DIR/preflight" -o /dev/null
grep -qi 'access-control-allow-origin: tauri://localhost' "$TEST_DIR/preflight"
curl --fail --silent "$BASE_URL/api/auth/register" -H 'Content-Type: application/json' \
  --data '{"username":"compose_hero","password":"ci-only-password-123456"}' > "$TEST_DIR/auth.json"
TOKEN=$(jq -er '.token' "$TEST_DIR/auth.json")
VERSION=$(jq -er '.version' "$TEST_DIR/auth.json")
curl --fail --silent "$BASE_URL/api/sync" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' --data "{\"clientAttributeRulesVersion\":1,\"baseVersion\":$VERSION,\"actions\":[]}" \
  | jq -e '.state and (.version > 0) and (has("rngSeed") | not)'
for attempt in {1..8}; do BACKUP_DIR="$TEST_DIR/backups" ./scripts/backup-local-db.sh; done
[[ "$(find "$TEST_DIR/backups" -name '*.sql.gz' | wc -l | tr -d ' ')" = 7 ]]
# Recover into a new empty database, never over the running source database.
"${COMPOSE[@]}" exec -T postgres createdb -U xianxia xianxia_restore_test
LATEST=$(find "$TEST_DIR/backups" -name '*.sql.gz' | sort | tail -1)
gunzip -c "$LATEST" | "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U xianxia -d xianxia_restore_test > /dev/null
[[ "$("${COMPOSE[@]}" exec -T postgres psql -At -U xianxia -d xianxia_restore_test -c 'SELECT count(*) FROM users')" = 1 ]]
# A failing pg_dump must not publish a partial file or prune successful backups.
mkdir "$TEST_DIR/bin"
printf '#!/bin/sh\nprintf partial\nexit 19\n' > "$TEST_DIR/bin/docker"
chmod +x "$TEST_DIR/bin/docker"
if PATH="$TEST_DIR/bin:$PATH" BACKUP_DIR="$TEST_DIR/backups" ./scripts/backup-local-db.sh; then
  echo 'Unexpected successful backup after pg_dump failure' >&2; exit 1
fi
[[ "$(find "$TEST_DIR/backups" -name '*.sql.gz' | wc -l | tr -d ' ')" = 7 ]]
[[ "$(find "$TEST_DIR/backups" -name '*.partial' | wc -l | tr -d ' ')" = 0 ]]
[[ ! -d "$TEST_DIR/backups/.backup.lock" ]]
echo 'Compose HTTP/auth/sync, 7-dump retention, failed-dump cleanup and restore passed.'
