#!/usr/bin/env bash
# smoke.sh <image>: proves the Lyftr Cloud image does what slice A4 promises. Run by CI
# (job cloud-image-smoke) and by hand:
#   docker build -f fly/cloud/Dockerfile -t lyftr-cloud:smoke .
#   fly/cloud/smoke.sh lyftr-cloud:smoke
# Uses docker run only (no compose), a named volume for /app/data and another for a file://
# replica. Every container and volume has a per-run name and is removed on exit.
set -euo pipefail

IMAGE="${1:?usage: smoke.sh <image>}"
ID="lyftr-smoke-$$-$(date +%s)"
DATA="$ID-data"
REPLICA="$ID-replica"
JWT="$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"
EMAIL="smoke-$$@example.test"
PASSWORD="smoke-pass-$$-ok"
CURRENT=""

cleanup() {
  docker ps -aq --filter "name=$ID" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker volume rm -f "$DATA" "$REPLICA" >/dev/null 2>&1 || true
}
trap cleanup EXIT

pass() { echo "PASS: $1"; }
fail() {
  echo "FAIL: $1" >&2
  if [ -n "$CURRENT" ]; then
    echo "--- logs of $CURRENT ---" >&2
    docker logs --tail 60 "$CURRENT" >&2 || true
  fi
  exit 1
}

BASE_ENV=(
  -e ENV=production -e PORT=3000 -e DB_PATH=/app/data/lyftr.db
  -e "JWT_SECRET=$JWT" -e CORS_ORIGIN=https://smoke.example.test
  # No outbound catalog fetch from CI; browse and search are not under test here.
  -e OEDB_CATALOG_URLS=off
  -e LITESTREAM_REPLICA_URL=file:///replica/db
)
VOLUMES=(-v "$DATA:/app/data" -v "$REPLICA:/replica")

# run_to_exit NAME [extra docker args...]: foreground run that must exit by itself.
# Sets RC and OUT.
run_to_exit() {
  local name="$ID-$1"
  shift
  set +e
  OUT="$(timeout 90 docker run --name "$name" "$@" "$IMAGE" 2>&1)"
  RC=$?
  set -e
  docker rm -f "$name" >/dev/null 2>&1 || true
}

start_detached() {
  CURRENT="$ID-$1"
  shift
  docker run -d --name "$CURRENT" -p 127.0.0.1::80 "$@" "$IMAGE" >/dev/null
}

base_url() {
  local hostport
  hostport="$(docker port "$CURRENT" 80/tcp | head -n1)"
  echo "http://127.0.0.1:${hostport##*:}"
}

http_code() { # METHOD PATH [JSON]
  local method="$1" path="$2" body="${3:-}"
  if [ -n "$body" ]; then
    curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X "$method" -H 'Content-Type: application/json' -d "$body" "$(base_url)$path" || true
  else
    curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X "$method" "$(base_url)$path" || true
  fi
}

wait_healthy() {
  for _ in $(seq 1 60); do
    if [ "$(docker inspect -f '{{.State.Running}}' "$CURRENT")" != "true" ]; then
      fail "container exited before /health answered"
    fi
    [ "$(http_code GET /health)" = "200" ] && return 0
    sleep 1
  done
  fail "/health through nginx did not return 200 within 60 s"
}

# a. nothing from the demo image is in this one.
CURRENT=""
# crond exists in busybox on every alpine image, so what must be absent is a crontab that
# runs anything of ours and a running crond (checked below once the container is up).
docker run --rm --entrypoint sh "$IMAGE" -c \
  '[ ! -e /app/reset.sh ] && [ ! -e /app/snapshot.sh ] && ! grep -rqsE "reset\.sh|snapshot\.sh|lyftr" /etc/crontabs /etc/periodic' \
  || fail "image contains reset.sh, snapshot.sh or a crontab entry"
pass "image has no reset.sh, no snapshot.sh and no crontab"

docker volume create "$DATA" >/dev/null
docker volume create "$REPLICA" >/dev/null

# b. an empty volume with no replica must not boot.
run_to_exit empty "${VOLUMES[@]}" "${BASE_ENV[@]}"
[ "$RC" -ne 0 ] && [ "$RC" -ne 124 ] || fail "booted on an empty volume with no replica and no ALLOW_FRESH_DB (exit $RC)"
echo "$OUT" | grep -q 'ALLOW_FRESH_DB' || fail "refusal does not name ALLOW_FRESH_DB"
pass "empty volume without ALLOW_FRESH_DB exits $RC and names the variable"

# e. the demo flag refuses to boot (even when everything else would let it).
run_to_exit demo -e DEMO_MODE=true -e ALLOW_FRESH_DB=true "${BASE_ENV[@]}"
[ "$RC" -ne 0 ] && [ "$RC" -ne 124 ] || fail "DEMO_MODE=true booted (exit $RC)"
echo "$OUT" | grep -q 'DEMO_MODE' || fail "demo refusal does not name DEMO_MODE"
pass "DEMO_MODE=true refuses to boot"

# c. first boot with ALLOW_FRESH_DB=true.
start_detached first -e ALLOW_FRESH_DB=true "${VOLUMES[@]}" "${BASE_ENV[@]}"
wait_healthy
pass "GET /health through nginx returns 200"
[ "$(http_code GET /api/v1/info)" = "200" ] || fail "GET /api/v1/info did not return 200"
pass "GET /api/v1/info answers"
# Captured first for the same reason as the boot log below: piped, a crond that is found can fail the
# pipeline and read as absent.
procs="$(docker exec "$CURRENT" ps)" || fail "could not list the container's processes"
if grep -q '[c]rond' <<<"$procs"; then
  fail "crond is running in the container"
fi
pass "no crond running"

# d. write a row, wait for replication, lose the volume's database, boot again.
code="$(http_code POST /api/v1/auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
{ [ "$code" = "200" ] || [ "$code" = "201" ]; } || fail "register returned $code"
pass "registered a user through the API"

replicated=""
for _ in $(seq 1 30); do
  if docker run --rm --entrypoint sh -v "$REPLICA:/replica" "$IMAGE" -c 'find /replica -type f -name "*.ltx" | grep -q .'; then
    replicated=1
    break
  fi
  sleep 1
done
[ -n "$replicated" ] || fail "no replica files appeared within 30 s"
sleep 3 # one more sync interval (default 1 s) so the register write is in the stream
pass "the replica has data"

docker stop -t 30 "$CURRENT" >/dev/null
exit_code="$(docker inspect -f '{{.State.ExitCode}}' "$CURRENT")"
[ "$exit_code" != "137" ] || fail "container needed SIGKILL on stop (exit 137): SIGTERM did not reach the backend in time"
pass "container stopped on SIGTERM (exit $exit_code)"
docker rm "$CURRENT" >/dev/null
CURRENT=""

# Simulate volume loss: everything in /app/data, including Litestream's local metadata.
docker run --rm --entrypoint sh -v "$DATA:/app/data" "$IMAGE" -c 'find /app/data -mindepth 1 -delete'
pass "deleted the database and everything else on the data volume"

start_detached second "${VOLUMES[@]}" "${BASE_ENV[@]}"
wait_healthy
# Read the whole log first: piped into grep -q under pipefail, a match ends grep early, docker logs
# dies of SIGPIPE on its next line, and a restore that happened is reported as missing.
boot_log="$(docker logs "$CURRENT" 2>&1)"
grep -q 'restored /app/data/lyftr.db from the replica' <<<"$boot_log" || fail "second boot did not restore from the replica"
pass "second boot (no ALLOW_FRESH_DB) restored the database"
code="$(http_code POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
[ "$code" = "200" ] || fail "the registered user could not log in after the restore (HTTP $code)"
pass "the same user logs in after the restore"

# f. the drill works inside the restored container.
docker exec "$CURRENT" /app/drill.sh || fail "/app/drill.sh exited non-zero"
pass "/app/drill.sh exits 0"

# g. nginx dying must end the container (a Fly health check restarts nothing by itself).
docker exec "$CURRENT" nginx -s stop
stopped=""
for _ in $(seq 1 45); do
  if [ "$(docker inspect -f '{{.State.Running}}' "$CURRENT")" != "true" ]; then
    stopped=1
    break
  fi
  sleep 1
done
[ -n "$stopped" ] || fail "the container kept running after nginx exited"
pass "the container exits when nginx dies"
docker rm "$CURRENT" >/dev/null
CURRENT=""

# h. a zero-byte database file (a boot that died before its first write) is not a database.
docker run --rm --entrypoint sh -v "$DATA:/app/data" "$IMAGE" -c 'find /app/data -mindepth 1 -delete; : > /app/data/lyftr.db; : > /app/data/lyftr.db-wal'
start_detached third "${VOLUMES[@]}" "${BASE_ENV[@]}"
wait_healthy
code="$(http_code POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
[ "$code" = "200" ] || fail "an empty database file was taken for a database: the user cannot log in (HTTP $code)"
pass "a zero-byte database file is restored over, not booted"

echo "ALL PASS"
