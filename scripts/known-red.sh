#!/usr/bin/env bash
# known-red.sh BRANCH: is the newest finished CI run of BRANCH red, and where? Ask it about the
# parent before pushing a branch stacked on it. Exit 0 green, 1 red, 2 no answer.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: known-red.sh BRANCH" >&2; exit 2; }
run="$(gh run list -w ci.yml -b "$1" -L 30 --json databaseId,conclusion,headSha \
  --jq 'map(select(.conclusion=="success" or .conclusion=="failure"))[0] // empty | [.databaseId, .conclusion, .headSha[:8]] | @tsv')" || exit 2
[ -n "$run" ] || { echo "$1: no finished CI run" >&2; exit 2; }
read -r id conclusion sha <<<"$run"
echo "$1: $conclusion at $sha (run $id)"
[ "$conclusion" = failure ] || exit 0
gh run view "$id" --json jobs --jq '.jobs[] | select(.conclusion=="failure")
  | "  \(.name): \([.steps[] | select(.conclusion=="failure").name] | join(", "))"' || exit 2
exit 1
