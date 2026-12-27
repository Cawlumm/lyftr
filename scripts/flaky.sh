#!/usr/bin/env bash
# flaky.sh [RUN_ID...]: e2e tests that passed only on their retry, counted. Without ids, the ten
# newest green CI runs. A green run hides these: Playwright retries once on CI.
set -euo pipefail
if [ $# -eq 0 ]; then
  ids="$(gh run list -w ci.yml -s success -L 10 --json databaseId --jq '.[].databaseId')"
  # shellcheck disable=SC2086
  set -- $ids
fi
found=""; shards=0
for run in "$@"; do
  jobs="$(gh run view "$run" --json jobs --jq '.jobs[] | select((.name | startswith("Playwright E2E shard")) and .conclusion=="success").databaseId')"
  for job in $jobs; do
    shards=$((shards + 1))
    log="$(gh run view --job "$job" --log)"
    found+="$(sed -E 's/\x1b\[[0-9;]*m//g; s/^.*[0-9]Z //' <<<"$log" |
      awk '/^ +[1-9][0-9]* flaky/ {on=1; next} on && /› / {sub(/^.*\] › /, ""); print; next} {on=0}' |
      sed -E 's/:[0-9]+:[0-9]+//; s/ *(─)* *$//')"$'\n'
  done
done
echo "read $shards green shards of $# runs"
sort <<<"$found" | sed '/^ *$/d' | uniq -c | sort -rn
