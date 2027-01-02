#!/usr/bin/env bash
# Makes what the hosted server for phones needs in one Google project. A person signed in to gcloud as
# the owner of that project runs it. It looks before it makes, so running it again changes nothing.
#
#   DRY_RUN=1 ./setup.sh base      print every command and run none
#   ./setup.sh base                accounts, database, secret, image store, a private service, GitHub's sign-in
#   ./setup.sh firebase            what ACCOUNT_LOGIN=firebase needs: the API and the server's role in it
#   ./setup.sh mail                the empty secret for the mail service's password, which the server may read
#   ./setup.sh shop                the empty secret for the payment company's key, which the server may read
#   ./setup.sh protect             point-in-time recovery and a daily copy (these are never free)
#   ./setup.sh check               look at what is there and say what is wrong
#   ./setup.sh open                LETS EVERYBODY ON THE INTERNET REACH THE SERVER
#   ./setup.sh close               takes that back
#   ./setup.sh back REVISION       send everybody to an earlier version, while public only to a fit one
#
# Nothing but open makes the service public, and no key file is ever made.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

need PROJECT REGION
DATABASE=${DATABASE:-(default)}
accounts

apis() {
  run gcloud services enable --project="$PROJECT" run.googleapis.com firestore.googleapis.com firebaserules.googleapis.com \
    secretmanager.googleapis.com artifactregistry.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
}

service_accounts() {
  local a
  for a in run deploy; do
    there gcloud iam service-accounts describe "$SERVICE-$a@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" ||
      run gcloud iam service-accounts create "$SERVICE-$a" --project="$PROJECT" --display-name="$SERVICE $a"
  done
}

database() {
  there gcloud firestore databases describe --database="$DATABASE" --project="$PROJECT" ||
    run gcloud firestore databases create --database="$DATABASE" --project="$PROJECT" --location="$REGION" \
      --type=firestore-native --delete-protection

  # The one role the server has in the project, and it holds for this database only.
  run gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUN_AS" --role=roles/datastore.user \
    --condition="title=$SERVICE-$(tr -dc 'a-z0-9-' <<<"$DATABASE"),expression=resource.name==\"projects/$PROJECT/databases/$DATABASE\"" \
    --format=none

  # A copy put back has its indexes and not its time-to-live rules, so this is run for it too.
  local group field ttl
  while read -r group field ttl; do
    if [[ $ttl == true ]]; then # one after the other: a field takes one change at a time
      run gcloud firestore indexes fields update "$field" --collection-group="$group" --database="$DATABASE" \
        --project="$PROJECT" --disable-indexes --quiet
      run gcloud firestore fields ttls update "$field" --collection-group="$group" --database="$DATABASE" \
        --project="$PROJECT" --enable-ttl --async --quiet
    else
      run gcloud firestore indexes fields update "$field" --collection-group="$group" --database="$DATABASE" \
        --project="$PROJECT" --disable-indexes --async --quiet
    fi
  done < <(jq -r '.fieldOverrides[] | "\(.collectionGroup) \(.fieldPath) \(.ttl // false)"' "$here/../backend/firestore/indexes.json")
}

# firebase lets the server keep its passwords with Firebase Authentication. It switches no sign-in method
# on and costs nothing. A role of its own, so that it holds no more than the calls the server makes:
# sendEmail is for the mail that sets a new password.
firebase() {
  run gcloud services enable --project="$PROJECT" identitytoolkit.googleapis.com
  local how=create
  there gcloud iam roles describe "$AUTH_ROLE" --project="$PROJECT" && how=update
  run gcloud iam roles "$how" "$AUTH_ROLE" --project="$PROJECT" --title="$SERVICE accounts at Firebase" \
    --permissions=firebaseauth.users.create,firebaseauth.users.get,firebaseauth.users.update,firebaseauth.users.delete,firebaseauth.users.sendEmail \
    --stage=GA --quiet --format=none
  run gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUN_AS" \
    --role="projects/$PROJECT/roles/$AUTH_ROLE" --condition=None --format=none
}

# left_out says whether Google's log already leaves that page out. "describe" takes no --filter.
left_out() {
  ! dry && gcloud logging sinks describe _Default --project="$PROJECT" --flatten='exclusions[]' --format='value(exclusions.name)' 2>/dev/null |
    grep -x "$SERVICE-account-action" >/dev/null
}

# logs keeps the page for a new password out of Google's log of requests: its address holds the code that
# sets the password. The server's own log leaves it out by itself.
logs() {
  local filter="resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$SERVICE\" AND httpRequest.requestUrl:\"/account/action\""
  left_out ||
    run gcloud logging sinks update _Default --project="$PROJECT" --add-exclusion="name=$SERVICE-account-action,filter=$filter"
}

# rules shuts the door that phones and browsers have to a Firestore database. The server does not come
# through it: it is let in by its role.
rules() {
  local api=https://firebaserules.googleapis.com/v1/projects/$PROJECT name=cloud.firestore body made=RULESET release
  [[ $DATABASE == '(default)' ]] || name=cloud.firestore/$DATABASE
  body=$(jq -n '{source: {files: [{name: "firestore.rules", content: "rules_version = \"2\";\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} { allow read, write: if false; }\n  }\n}\n"}]}}')
  if dry; then google POST "$api/rulesets" "$body"; else made=$(google POST "$api/rulesets" "$body" | tail -n +2 | jq -re .name); fi
  release=$(jq -n --arg n "projects/$PROJECT/releases/$name" --arg r "$made" '{name: $n, rulesetName: $r}')
  google POST "$api/releases" "$release" >/dev/null 2>&1 ||
    google PATCH "$api/releases/$name" "$(jq -n --argjson r "$release" '{release: $r}')" >/dev/null
  echo "+ rules of $name: nobody"
}

secret() {
  there gcloud secrets describe "$SECRET" --project="$PROJECT" ||
    run gcloud secrets create "$SECRET" --project="$PROJECT" --replication-policy=automatic
  if ! says gcloud secrets versions list "$SECRET" --project="$PROJECT" --limit=1 --format='value(name)'; then
    echo "+ a new random value for $SECRET, shown to nobody"
    dry || openssl rand -hex 32 | tr -d '\n' | gcloud secrets versions add "$SECRET" --project="$PROJECT" --data-file=-
  fi
  run gcloud secrets add-iam-policy-binding "$SECRET" --project="$PROJECT" --member="serviceAccount:$RUN_AS" \
    --role=roles/secretmanager.secretAccessor --format=none
}

# empty_secret makes the place for a password or key that another company gave us, and leaves it empty: a
# person puts it there (RUNBOOK.md). A secret without a value costs nothing.
empty_secret() { # NAME
  there gcloud secrets describe "$1" --project="$PROJECT" ||
    run gcloud secrets create "$1" --project="$PROJECT" --replication-policy=automatic
  run gcloud secrets add-iam-policy-binding "$1" --project="$PROJECT" --member="serviceAccount:$RUN_AS" \
    --role=roles/secretmanager.secretAccessor --format=none
}

images() {
  there gcloud artifacts repositories describe "$REPOSITORY" --location="$REGION" --project="$PROJECT" ||
    run gcloud artifacts repositories create "$REPOSITORY" --repository-format=docker --location="$REGION" --project="$PROJECT"
  # The five newest stay, for going back; anything else goes after a day.
  run gcloud artifacts repositories set-cleanup-policies "$REPOSITORY" --location="$REGION" --project="$PROJECT" \
    --policy="$here/images.json" --no-dry-run
}

# The service must exist before anybody can be let in to it alone, so it starts as Google's example page.
service() {
  there gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" ||
    run gcloud run deploy "$SERVICE" --image=us-docker.pkg.dev/cloudrun/container/hello --region="$REGION" \
      --project="$PROJECT" --service-account="$RUN_AS" --min=0 --max=2 --memory=256Mi --no-allow-unauthenticated --quiet
}

# github lets one workflow of one repository be the deploy account, for as long as its run lasts. All of it
# must fit: the repository by its number, the branch main and the environment, which has a person to agree.
github() {
  need GITHUB_REPOSITORY_ID
  local pool=(--project="$PROJECT" --location=global) number=PROJECT_NUMBER
  there gcloud iam workload-identity-pools describe github "${pool[@]}" ||
    run gcloud iam workload-identity-pools create github "${pool[@]}" --display-name="GitHub Actions"
  there gcloud iam workload-identity-pools providers describe "$SERVICE" "${pool[@]}" --workload-identity-pool=github ||
    run gcloud iam workload-identity-pools providers create-oidc "$SERVICE" "${pool[@]}" --workload-identity-pool=github \
      --issuer-uri=https://token.actions.githubusercontent.com \
      --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
      --attribute-condition="assertion.repository_id == '$GITHUB_REPOSITORY_ID' && assertion.ref == 'refs/heads/main' && assertion.environment == '$SERVICE'"
  dry || number=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
  run gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_AS" --project="$PROJECT" --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/github/attribute.repository_id/$GITHUB_REPOSITORY_ID" --format=none

  # What the deploy account may do, each on one thing. It cannot open the service to the public: that
  # takes run.services.setIamPolicy, which none of these have. It never sees the database or the secret.
  run gcloud iam service-accounts add-iam-policy-binding "$RUN_AS" --project="$PROJECT" \
    --member="serviceAccount:$DEPLOY_AS" --role=roles/iam.serviceAccountUser --format=none
  run gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" --location="$REGION" --project="$PROJECT" \
    --member="serviceAccount:$DEPLOY_AS" --role=roles/artifactregistry.writer --format=none
  local role
  for role in roles/run.developer roles/run.invoker; do
    run gcloud run services add-iam-policy-binding "$SERVICE" --region="$REGION" --project="$PROJECT" \
      --member="serviceAccount:$DEPLOY_AS" --role="$role" --format=none
  done
}

protect() {
  run gcloud firestore databases update --database="$DATABASE" --project="$PROJECT" --enable-pitr
  says gcloud firestore backups schedules list --database="$DATABASE" --project="$PROJECT" --format='value(name)' ||
    run gcloud firestore backups schedules create --database="$DATABASE" --project="$PROJECT" --recurrence=daily --retention=14d
}

check() {
  local bad=0 who role
  wrong() { echo "WRONG: $*"; bad=1; }
  [[ $(curl -s -o /dev/null -w '%{http_code}' "https://firestore.googleapis.com/v1/projects/$PROJECT/databases/$DATABASE/documents/people") == 403 ]] ||
    wrong "the database does not turn a stranger away with 403"
  local public revisions revision why
  public=$(public_members)
  if [ -n "$public" ]; then
    echo "NOTE: the service is open to the public"
    revisions=$(reachable)
    for revision in $revisions; do
      why=$(unfit "$revision")
      [ -z "$why" ] || wrong "$revision can be asked by everybody and $why"
    done
  fi
  # Everybody who can reach the database: the server, and the owners of the project.
  while read -r who role; do
    [[ $who == "serviceAccount:$RUN_AS" && ($role == roles/datastore.user || $role == "projects/$PROJECT/roles/$AUTH_ROLE") ]] || [[ $role == roles/owner && $who == user:* ]] ||
      echo "LOOK: $role for $who"
  done < <(gcloud projects get-iam-policy "$PROJECT" --flatten='bindings[].members' --format='value(bindings.members,bindings.role)')
  for who in "$RUN_AS" "$DEPLOY_AS"; do
    ! says gcloud iam service-accounts keys list --iam-account="$who" --project="$PROJECT" --managed-by=user --format='value(name)' ||
      wrong "$who has a key file"
  done
  left_out ||
    wrong "Google's request log would keep the address of the page for a new password: run setup.sh logs"
  [[ $bad == 0 ]] && echo "nothing wrong found"
}

# may_open holds open to what was decided, for every version that can be asked (lib.sh, unfit).
may_open() {
  local service revisions revision why
  service=$(gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" --format=json)
  [ -n "$(serving <<<"$service")" ] || die "no version of the server has the traffic: deploy first"
  revisions=$(reachable)
  for revision in $revisions; do
    why=$(unfit "$revision")
    [ -z "$why" ] ||
      die "$revision $why. Set the secret PHONES_INVITE_CODE, or the variable PHONES_REALLY_OPEN=1 to let anybody make an account, and deploy (RUNBOOK.md, 'Open the server')"
  done
}

# back sends everybody to an earlier version. While the service is public, only to one that may be.
back() { # REVISION
  local revision=${1:?a revision, such as the deploy named} public why
  if ! dry; then
    public=$(public_members)
    if [ -n "$public" ]; then
      why=$(unfit "$revision")
      [ -z "$why" ] || die "the service is public and $revision $why. Close it first (setup.sh close), or go back to another one"
    fi
  fi
  run gcloud run services update-traffic "$SERVICE" --region="$REGION" --project="$PROJECT" \
    --to-revisions="$revision=100" --quiet
}

open_service() {
  dry || may_open
  cat <<EOF
This opens the server to EVERYBODY on the internet, at our own address and at Google's. Signing in, asking
for a reset mail and making an account can then be tried by anybody. Who may make an account is what the
running version says: with an invite code only who has it. To take it back: setup.sh close
EOF
  run gcloud run services add-iam-policy-binding "$SERVICE" --region="$REGION" --project="$PROJECT" \
    --member=allUsers --role=roles/run.invoker --format=none
}

# close_service takes away every way in that is for no one in particular.
close_service() {
  local members='allUsers allAuthenticatedUsers' member
  if ! dry; then
    members=$(public_members)
    [ -n "$members" ] || { echo "the service is private already"; return; }
  fi
  for member in $members; do
    run gcloud run services remove-iam-policy-binding "$SERVICE" --region="$REGION" --project="$PROJECT" \
      --member="$member" --role=roles/run.invoker --format=none
  done
  echo "Google takes a few minutes to hold to it (typically 2). If that is too long: RUNBOOK.md, 'Close it again'"
}

case ${1:-} in
  base) apis; service_accounts; database; rules; secret; images; logs; service; github ;;
  database) database; rules ;;
  firebase) firebase; logs ;;
  logs) logs ;;
  mail) empty_secret "$MAIL_SECRET" ;;
  shop) empty_secret "$SHOP_SECRET" ;;
  protect) protect ;;
  check) check ;;
  open) open_service ;;
  close) close_service ;;
  back) back "${2:-}" ;;
  *) die "usage: setup.sh base|database|firebase|logs|mail|shop|protect|check|open|close|back" ;;
esac
