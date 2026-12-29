#!/usr/bin/env bash
# What only the real Firebase project can show before ACCOUNT_LOGIN=firebase is used on it (RUNBOOK.md).
# It makes one test user, tries what the server does and what a stranger with the mailed key could do,
# and deletes the user again. It prints no password, token, key, code or address of the project.
#
#   PROJECT=… SERVER_ACCOUNT=phones-run@….iam.gserviceaccount.com GOOGLE_AUDIENCE=…|none \
#     APPLE_BUNDLE_ID=…|none [OWN_MAIL=1] [SIGNUP_STAYS_ON=1] [MAIL_TO=…] check-firebase.sh
#
# Exit 0: everything was tried and is as it should be. 1: something is wrong. 2: something was not tried.
#
# SERVER_ACCOUNT: the calls are made as the server's account, so whoever runs this needs
# roles/iam.serviceAccountTokenCreator on it. GOOGLE_AUDIENCE: the Web client ID of the Google sign-in
# method, to try a first sign-in with Google; none if the server will not offer it. APPLE_BUNDLE_ID: the
# bundle ID of the iOS app, which the Apple sign-in method must have as its client ID (RUNBOOK.md); none if
# the server will not offer it. SIGNUP_STAYS_ON: set
# once it was decided to leave sign-up by clients on (RUNBOOK.md). OWN_MAIL: the server has a mail server and
# mails the link itself, so where Google's link points does not matter. MAIL_TO: a mailbox you read, to get
# one mail of Google's at; without it, and with OWN_MAIL, no mail is sent. The settings are read as whoever is
# signed in to gcloud.
set -euo pipefail

: "${PROJECT:?}" "${SERVER_ACCOUNT:?}" "${GOOGLE_AUDIENCE:?the Web client ID, or none}"
: "${APPLE_BUNDLE_ID:?the bundle ID of the app, or none}"
for tool in gcloud curl jq; do command -v "$tool" >/dev/null || { echo "needs $tool" >&2; exit 1; }; done

api=https://identitytoolkit.googleapis.com/v1
work=$(mktemp -d)
failed=0
untried=0
id=
other=
address=${MAIL_TO:-check-$RANDOM$RANDOM@example.com}
password=$(head -c 24 /dev/urandom | base64)

umask 077
printf 'Authorization: Bearer %s\n' "$(gcloud auth print-access-token --impersonate-service-account="$SERVER_ACCOUNT" 2>/dev/null)" >"$work/token"
[[ $(wc -c <"$work/token") -gt 40 ]] || { echo "no token for the server's account" >&2; exit 1; }

# post URL BODY [header…]: the status on stdout, the answer in $work/answer. The body is never an argument.
post() {
  local url=$1 body=$2
  shift 2
  local headers=()
  for h in "$@"; do headers+=(-H "$h"); done
  printf '%s' "$body" | curl -sS -m 20 -o "$work/answer" -w '%{http_code}' -H 'Content-Type: application/json' \
    "${headers[@]}" --data-binary @- "$url"
}
owner() { post "$api/projects/$PROJECT/$1" "$2" "@$work/token"; }
server() { post "$api/$1" "$2" "@$work/token"; }
code_of() { jq -r '.error.message // .error.status // ""' "$work/answer" 2>/dev/null | cut -d' ' -f1; }
ok() { echo "ok    $1"; }
bad() { echo "FAIL  $1 ($(code_of))"; failed=1; }
skip() { echo "SKIP  $1"; untried=1; }
expect() { [[ $2 == 200 ]] && ok "$1" || bad "$1"; }

remove() { [[ $(owner accounts:delete "$(jq -n --arg i "$1" '{localId:$i}')") == 200 ]] || { echo "FAIL  delete this test user by hand: $1"; failed=1; }; }
# The end of every way out: the test users go, and a step that was not tried is never a success.
cleanup() {
  local status=$?
  set +e
  [[ -z $other ]] || remove "$other"
  [[ -z $id ]] || remove "$id"
  rm -rf "$work"
  if [[ $failed == 1 || ($status != 0 && $status != 2) ]]; then echo "WRONG: see FAIL above"; exit 1; fi
  if [[ $untried == 1 || $status == 2 ]]; then echo "NOT DONE: see SKIP above"; exit 2; fi
  echo "all tried, all as it should be"
}
trap cleanup EXIT

body() { jq -n --arg e "$address" --arg p "$password" "$1"; }

echo "1. The server without any API key"
expect "make a user" "$(owner accounts "$(body '{email:$e,password:$p}')")"
id=$(jq -r '.localId // ""' "$work/answer")
[[ -n $id ]] || exit 1
began=$(date +%s%N)
expect "sign in" "$(server accounts:signInWithPassword "$(body '{email:$e,password:$p,returnSecureToken:true}')")"
expect "look the user up" "$(owner accounts:lookup "$(jq -n --arg i "$id" '{localId:[$i]}')")"
echo "note  those two calls took $((($(date +%s%N) - began) / 1000000)) ms; a refused sign-in waits 2000, which must be well above what they take from the server"
jq -e '.users[0].passwordUpdatedAt' "$work/answer" >/dev/null && ok "the lookup says when the password was set" || bad "no passwordUpdatedAt: a change past the server goes unnoticed"

echo "2. The reset mail and its code, without any API key"
expect "make a reset link" "$(owner accounts:sendOobCode "$(body '{requestType:"PASSWORD_RESET",email:$e,userIp:"192.0.2.1",returnOobLink:true}')")"
link=$(jq -r '.oobLink // ""' "$work/answer")
oob=$(printf '%s' "$link" | sed -n 's/.*[?&]oobCode=\([^&]*\).*/\1/p')
if [[ ${OWN_MAIL:-} == 1 ]]; then
  [[ -n $oob ]] && ok "the link holds a code, which is all the server takes from it" || bad "no code in the link"
else
  case $link in *'/account/action?'*) ok "the link opens our page" ;; *) echo "FAIL  Google's link does not open /account/action: give the server a mail server and run with OWN_MAIL=1 (RUNBOOK.md)"; failed=1 ;; esac
fi
mailed=$(printf '%s' "$link" | sed -n 's/.*[?&]apiKey=\([A-Za-z0-9_-]*\).*/\1/p')
expect "check the code" "$(server accounts:resetPassword "$(jq -n --arg c "$oob" '{oobCode:$c}')")"
password=$(head -c 24 /dev/urandom | base64)
expect "use the code" "$(server accounts:resetPassword "$(jq -n --arg c "$oob" --arg p "$password" '{oobCode:$c,newPassword:$p}')")"
if [[ -n ${MAIL_TO:-} && ${OWN_MAIL:-} != 1 ]]; then
  expect "send one real mail" "$(owner accounts:sendOobCode "$(body '{requestType:"PASSWORD_RESET",email:$e,userIp:"192.0.2.1"}')")"
  echo "note  open the mail: its link must open our page and say whose password it is"
fi

echo "3. The settings of sign-in"
printf 'Authorization: Bearer %s\n' "$(gcloud auth print-access-token 2>/dev/null)" >"$work/mine"
status=$(curl -sS -m 20 -o "$work/answer" -w '%{http_code}' -H "@$work/mine" -H "x-goog-user-project: $PROJECT" \
  "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT/config")
signup=unknown
if [[ $status == 200 ]]; then
  if jq -e '.client.permissions.disabledUserSignup == true' "$work/answer" >/dev/null; then signup=off; else signup=on; fi
  # Else a sign-in with Google takes over an unverified password account, and answers tell which addresses exist.
  if jq -e '.signIn.allowDuplicateEmails == true' "$work/answer" >/dev/null; then ok "each provider has its own account"
  else echo "FAIL  one account for one address: set Authentication > Settings > User account linking to Create multiple accounts"; failed=1; fi
  if jq -e '.emailPrivacyConfig.enableImprovedEmailPrivacy == true' "$work/answer" >/dev/null; then ok "email enumeration protection is on"
  else echo "FAIL  email enumeration protection is off: turn it on under Authentication > Settings > User actions"; failed=1; fi
fi
case $signup in
  off) ok "sign-up by clients is off" ;;
  on) if [[ ${SIGNUP_STAYS_ON:-} == 1 ]]; then ok "sign-up by clients is on, as decided: step 4 must hold"
      else echo "FAIL  sign-up by clients is on: turn off Authentication > Settings > User actions > Enable create (sign-up)"; failed=1; fi ;;
  *) skip "the setting could not be read ($status): run this signed in to gcloud as the owner of the project" ;;
esac

# The list of bundle IDs alone is not enough: every sign-in with Apple is then refused with "audience does
# not match".
if [[ $APPLE_BUNDLE_ID != none ]]; then
  status=$(curl -sS -m 20 -o "$work/answer" -w '%{http_code}' -H "@$work/mine" -H "x-goog-user-project: $PROJECT" \
    "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT/defaultSupportedIdpConfigs/apple.com")
  case $status in
    200) if jq -e --arg id "$APPLE_BUNDLE_ID" '.enabled == true and .clientId == $id' "$work/answer" >/dev/null; then ok "Apple sign-in takes the app's tokens"
         else echo "FAIL  Apple sign-in must be on, with clientId set to the app's bundle ID (RUNBOOK.md)"; failed=1; fi ;;
    404) echo "FAIL  Apple sign-in is not set up: add it under Authentication > Sign-in method (RUNBOOK.md)"; failed=1 ;;
    *) skip "the Apple sign-in method could not be read ($status): run this signed in to gcloud as the owner of the project" ;;
  esac
fi

echo "4. A first sign-in with Google, as the server asks for it (sign-up by clients: $signup)"
if [[ $GOOGLE_AUDIENCE == none ]]; then
  ok "not offered"
else
  # A token of Google's for our own client, about the server's account: nobody has to sign in.
  token=$(gcloud auth print-identity-token --impersonate-service-account="$SERVER_ACCOUNT" --audiences="$GOOGLE_AUDIENCE" --include-email 2>/dev/null || true)
  status=$(server accounts:signInWithIdp "$(printf '%s' "$token" | jq -Rs '{postBody: ("providerId=google.com&id_token=" + .), requestUri: "http://localhost", returnSecureToken: true}')")
  other=$(jq -r '.localId // ""' "$work/answer")
  case $status:$(code_of) in
    200:*) if [[ $(jq -r '.isNewUser // false' "$work/answer") == true ]]; then ok "a first sign-in makes its user"
           else skip "that user was there already: it was not a first sign-in, run this again"; fi ;;
    *ADMIN_ONLY_OPERATION* | *OPERATION_NOT_ALLOWED*) bad "a first sign-in is refused with sign-up by clients $signup (RUNBOOK.md says what then)" ;;
    *) skip "Google took no token made this way ($status $(code_of)): try a first sign-in with the app instead" ;;
  esac
fi

echo "5. A stranger with the key that Google puts into its links"
if [[ -z $link ]]; then
  skip "no link was made, so its key is not known"
elif [[ -z $mailed ]]; then
  ok "the link carries no API key"
else
  printf 'X-Goog-Api-Key: %s\n' "$mailed" >"$work/key"
  # Refused for the key, not for what was asked: 403.
  refused() {
    local status
    status=$(post "$api/$2" "$3" "@$work/key")
    if [[ $status == 403 ]]; then ok "$1 is refused"; else echo "FAIL  $1 is not refused by the key ($status $(code_of)): restrict it (RUNBOOK.md), wait five minutes"; failed=1; fi
  }
  refused "signing in" accounts:signInWithPassword "$(body '{email:$e,password:$p}')"
  refused "asking for a mail" accounts:sendOobCode "$(body '{requestType:"PASSWORD_RESET",email:$e}')"
  refused "using a code" accounts:resetPassword '{"oobCode":"none","newPassword":"a-password-nobody-has"}'
  refused "signing up" accounts:signUp '{"email":"stranger@example.com","password":"a-password-nobody-has"}'
  # Should it have worked, what it made goes again.
  stray=$(jq -r '.localId // ""' "$work/answer")
  [[ -z $stray ]] || remove "$stray"
fi

cat <<'M'
By hand, with a client of this server against this project:
  - Apple, if offered: a first sign-in makes an account.
  - A reset mail asked for (POST /api/v1/auth/password/forgot) arrives, its link opens the page, and the page sets the password.
M
