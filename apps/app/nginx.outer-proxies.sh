#!/bin/sh
# Run by the nginx image at container start. OUTER_PROXY_ADDRESSES names the reverse proxies that
# stand in front of this web container. A request from one of them says, in X-Forwarded-For, who is
# visiting; a request from anyone else cannot. Without the list behind such a proxy every visitor has
# the proxy's address, and the backend's sign-in limits are one budget for all of them.
#
# Unset or blank writes nothing. A value that cannot be used stops the container: half a list would
# look like it works. Every entry is checked before it reaches nginx, so none can add a line of its own.
set -euf
LC_ALL=C
export LC_ALL

conf="${1:-/etc/nginx/conf.d/outer-proxies.conf}"
rm -f "$conf"

fail() {
    echo "lyftr: OUTER_PROXY_ADDRESSES: $1" >&2
    echo "lyftr: it takes the addresses of your reverse proxy, e.g. 172.28.0.1 or 10.0.0.0/24, separated by commas. Remove it to start without." >&2
    exit 1
}

hextet='[0-9a-fA-F]{1,4}'
octet='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
rules=''
for entry in $(printf '%s' "${OUTER_PROXY_ADDRESSES:-}" | tr ',\t\r\n' '    '); do
    case $entry in
        *[!0-9a-fA-F.:/]*) fail "'$entry' is not an IP address or range (a host name cannot be used)" ;;
    esac
    address=${entry%%/*}
    case $address in
        # IPv6. Two colons at least, so that nothing here can be read as a host name. nginx takes some
        # mistyped ones (1::2::3), so the shape is checked here: one "::" at most, else all eight groups.
        *:*:*)
            case $address in
                *::*::* | *:::*) fail "'$entry' is not an IPv6 address" ;;
                *::*) groups="$hextet?(:$hextet?){2,7}" ;;
                *) groups="$hextet(:$hextet){7}" ;;
            esac
            printf '%s\n' "$address" | grep -Eqx "$groups" || fail "'$entry' is not an IPv6 address"
            widest=7 longest=128
            ;;
        *)
            printf '%s\n' "$address" | grep -Eqx "($octet\.){3}$octet" || fail "'$entry' is not an IP address or range"
            widest=12 longest=32
            ;;
    esac
    case $entry in
        */*)
            size=${entry#*/}
            case $size in
                '' | *[!0-9]* | ????*) fail "'$entry' has no readable range size after the /" ;;
            esac
            [ "$size" -le "$longest" ] || fail "'$entry' has a range size above $longest"
            # Whoever is in the list may claim any address. /12 is Docker's private block, the widest of use.
            [ "$size" -ge "$widest" ] || fail "'$entry' covers so many addresses that visitors could be among them and choose their own. Name the proxy itself"
            ;;
    esac
    rules="${rules}set_real_ip_from $entry;
"
done

[ -n "$rules" ] || exit 0

# Recursive: with a proxy behind a proxy, the visitor is the last address that is not one of them.
printf '%sreal_ip_header X-Forwarded-For;\nreal_ip_recursive on;\n' "$rules" > "$conf"

# nginx has the last word, on these lines alone, before it is started with them.
test_conf=$(mktemp)
printf 'events {}\nhttp { include %s; }\n' "$conf" > "$test_conf"
if ! said=$(nginx -t -q -c "$test_conf" 2>&1); then
    rm -f "$conf" "$test_conf"
    fail "nginx does not accept it: $said"
fi
rm -f "$test_conf"
echo "lyftr: the visitor's address is taken from X-Forwarded-For on requests from: $(printf '%s' "$rules" | sed 's/^set_real_ip_from //; s/;$//' | tr '\n' ' ')"
