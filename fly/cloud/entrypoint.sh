#!/bin/sh
# entrypoint.sh: container init for Lyftr Cloud.
#
# Order matters: refuse the demo flag, make sure a database exists (restoring it from the
# replica, never starting empty by accident), start nginx, then hand PID 1 to Litestream,
# which supervises the backend and flushes the replica on SIGTERM.
set -eu

DB=/app/data/lyftr.db
CONFIG=/etc/litestream.yml

# The demo account's password is published; it must never exist on the paid service.
case "$(printf '%s' "${DEMO_MODE:-}" | tr '[:upper:]' '[:lower:]')" in
  true|1|t|yes|on)
    echo "refusing to start: DEMO_MODE is on. This image is Lyftr Cloud; unset DEMO_MODE." >&2
    exit 1
    ;;
esac

mkdir -p /app/data
# shellcheck source=replica-url.sh
. /app/replica-url.sh

# -s, not -e: SQLite creates a zero-byte file on open, so a boot that died before its first
# write leaves one behind, and treating that as "database present" would start empty beside
# a replica full of accounts.
if [ ! -s "$DB" ]; then
  echo "[lyftr] no database at $DB, looking for a replica to restore"
  # Leftovers of a database that is gone: Litestream refuses to restore beside a stray
  # -wal or -shm, and its local bookkeeping describes a file that no longer exists.
  rm -rf "$DB" "$DB-wal" "$DB-shm" "$DB-litestream" "$(dirname "$DB")/.$(basename "$DB")-litestream"
  # -if-replica-exists: an empty replica is a clean exit 0 (decided below); any other
  # failure (bad key, unreachable bucket, corrupt chain) is non-zero and must stop us.
  if ! litestream restore -config "$CONFIG" -if-db-not-exists -if-replica-exists "$DB"; then
    echo "refusing to start: the restore from the replica failed. Starting empty would lose every account. See fly/cloud/RUNBOOK.md." >&2
    exit 1
  fi
  if [ -e "$DB" ]; then
    echo "[lyftr] restored $DB from the replica"
  elif [ "${ALLOW_FRESH_DB:-}" = "true" ]; then
    echo "[lyftr] WARNING: no replica and ALLOW_FRESH_DB=true: starting a brand new database. The first account to register becomes the admin."
  else
    echo "refusing to start: no database on the volume and no replica to restore from. For the very first deploy set ALLOW_FRESH_DB=true (fly secrets set ALLOW_FRESH_DB=true), then unset it. Otherwise follow fly/cloud/RUNBOOK.md." >&2
    exit 1
  fi
else
  echo "[lyftr] database present at $DB, skipping restore"
fi

# nginx is not Litestream's child, and a failing Fly health check only stops routing: it
# restarts nothing. So when nginx exits, stop Litestream (this shell's pid after the exec
# below), which drains the backend, flushes the replica and ends the container; the restart
# policy in fly.toml brings the machine back with both.
(
  nginx -g 'daemon off;' || true
  echo "[lyftr] nginx exited, stopping the container so it restarts whole" >&2
  kill -TERM $$
) &

# Litestream runs the backend as its child and forwards SIGTERM to it. If the backend exits
# so does the container, and Fly restarts the machine.
exec litestream replicate -config "$CONFIG" -exec /app/lyftr-api
