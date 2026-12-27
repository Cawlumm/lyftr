#!/usr/bin/env bash
# run-check.sh NAME CMD...: runs a test command in UTC, as CI does, keeps its whole log, shows the
# failures and the end, and exits with the command's own code. `CMD | tail` exits 0 when tests fail.
#   scripts/run-check.sh app npm run test -w @lyftr/mobile -- --ci --maxWorkers=2 src/lib/saveLog.test.ts
set -uo pipefail
[ $# -ge 2 ] || { echo "usage: run-check.sh NAME CMD..." >&2; exit 2; }
name="$1"; shift
root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
dir="${XDG_CACHE_HOME:-$HOME/.cache}/lyftr-checks"
mkdir -p "$dir" || exit 2
# The checkout's name too: two worktrees running the same check keep their own logs.
log="$dir/$(basename "$root")-$name.log"
TZ=UTC "$@" >"$log" 2>&1
rc=$?
if [ "$rc" -ne 0 ]; then
  sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -aE '^ *(FAIL|--- FAIL|● .* › )|error TS|exceeds budget' | sort -u | head -40
  echo "--- end of the log"
fi
tail -n 12 "$log"
echo "$name: exit $rc, whole log in $log"
exit "$rc"
