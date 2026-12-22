#!/bin/sh
# entrypoint.sh — container init for the Lyftr demo on Fly.io
#
# Responsibilities:
#   1. Put the demo back (reset.sh), so a deploy or restart never shows old data
#   2. Run it again at the top of every hour
#   3. Run the Go backend in a restart loop
#   4. Start nginx as PID 1 (exec replaces this shell process)
set -e

# Logged onto the /app/data volume (not /var/log) so it survives restarts/redeploys and is
# actually inspectable via `fly ssh console -C "cat /app/data/reset.log"`; also to `fly logs`.
reset() {
    /app/reset.sh 2>&1 | tee -a /app/data/reset.log || true
}

# Before the backend starts, so no visitor sees what was there.
reset

# A loop rather than crond: it keeps this environment, which the reset needs (DB_PATH, DEMO_MODE,
# JWT_SECRET).
while true; do
    sleep $((3600 - $(date +%s) % 3600))
    reset
done &

# Restart loop: brings the backend back if it ever exits.
# Running in background (&) so nginx can start as foreground PID 1.
while true; do
    echo "[lyftr] starting backend..."
    /app/lyftr-api || true
    echo "[lyftr] backend exited, restarting in 3s..."
    sleep 3
done &

# Brief pause so the backend is accepting connections before nginx gets traffic
sleep 2

exec nginx -g 'daemon off;'
