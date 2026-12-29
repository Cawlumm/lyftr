#!/bin/sh
# Starts a built frontend image and checks OUTER_PROXY_ADDRESSES on it: whose X-Forwarded-For its
# log believes, and that a value it cannot use stops it. CI runs it on every frontend build.
#   sh apps/app/scripts/check-outer-proxy.sh <image>
set -eu
image=$1
name=lyftr-outer-proxy-check
claimed=203.0.113.9
trap 'docker rm -f $name >/dev/null 2>&1' EXIT

# The address the log gives for one request that claims to be someone else, with $1 named.
logged() {
    docker rm -f $name >/dev/null 2>&1 || true
    docker run -d --name $name --add-host backend:127.0.0.1 -p 127.0.0.1:18090:80 -e "OUTER_PROXY_ADDRESSES=$1" "$image" >/dev/null
    for _ in $(seq 30); do curl -sf -o /dev/null -H "X-Forwarded-For: $claimed" http://127.0.0.1:18090/proxy-check && break; sleep 1; done
    docker logs $name 2>/dev/null | awk '/proxy-check/ { print $1; exit }'
}

fail() { echo "FAIL: $1" >&2; docker logs $name >&2 || true; exit 1; }

# Some other address named: the log shows who really connected, which is what gets named next.
peer=$(logged 192.0.2.1)
{ [ -n "$peer" ] && [ "$peer" != "$claimed" ]; } || fail "another address named, logged '$peer'"
seen=$(logged "$peer")
[ "$seen" = "$claimed" ] || fail "$peer named, logged '$seen' instead of $claimed"

if said=$(timeout 30 docker run --rm --add-host backend:127.0.0.1 -e OUTER_PROXY_ADDRESSES=caddy "$image" 2>&1); then
    fail "started with OUTER_PROXY_ADDRESSES=caddy"
fi
case $said in
    *"lyftr: OUTER_PROXY_ADDRESSES: 'caddy'"*) ;;
    *) fail "stopped on caddy without saying why: $said" ;;
esac
echo "ok: believes $peer only when named, refuses caddy"
