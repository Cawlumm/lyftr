# The hosted server for phones: runbook

One small server program on Google Cloud Run and one Firestore database behind it. The program holds nothing: it sleeps when nobody asks, up to two of it run at once, and it can be thrown away at any time. Everything that matters is in the database.

**Nothing here has run on Google yet.** The scripts were tried against stand-ins only. What is marked *to check* is taken from Google's documentation and must be seen to be true the first time.

This repository is public. The names of the project, its number, the addresses of the service and the accounts do not belong in it, in an issue or in a log.

## What is there

| Thing | Name | Who may use it |
|---|---|---|
| Service | `phones` | Private until somebody decides otherwise. At most 2 running, none kept awake |
| Database | `(default)`, or another name after a restore | The server's account only, and the owner of the project. Rules turn every phone and browser away |
| Secret | `phones-jwt-secret` | The server's account only |
| Images | `phones` | The deploy account writes. The five newest are kept |
| Server's account | `phones-run` | One role, on this one database, and to read its secret |
| Deploy account | `phones-deploy` | To store an image, deploy this service and ask it. It cannot make the service public, read the database or see the secret |

No account has a key file. GitHub vouches for the deploy workflow, and Google accepts that only for this repository, the branch `main` and the environment `phones`.

## What must be set

On the machine of the owner, for the scripts: `PROJECT`, `REGION`, `GITHUB_REPOSITORY_ID` (`gh api repos/OWNER/NAME --jq .id`) and, after a restore, `DATABASE`.

In GitHub, an environment named `phones` that only `main` may use, with the owner as required reviewer. In it, as **secrets**, because GitHub blots secrets out of the public logs and not variables: `PHONES_PROJECT`, `PHONES_REGION`, `PHONES_IDENTITY_PROVIDER` (`projects/NUMBER/locations/global/workloadIdentityPools/github/providers/phones`), `PHONES_DEPLOY_ACCOUNT` (the full address of `phones-deploy`), and `PHONES_DATABASE` only after a restore. As a variable: `PHONES_REGISTRATION`, `open` or `closed`. Unset is `closed`.

### Signing in with Apple and Google

Off until these are there. [The guide](../docs/guides/demo-and-registration.md#signing-in-with-apple-or-google) says what they are and where Apple and Google give them out.

1. In the same GitHub environment, as secrets: `PHONES_GOOGLE_CLIENT_IDS`, `PHONES_APPLE_CLIENT_IDS`, `PHONES_APPLE_TEAM_ID` and `PHONES_APPLE_KEY_ID`. Only one of the two providers is fine; of Apple's three, all or none.
2. Apple's private key is a real secret and does not go to GitHub. Put the file straight into Google's, and let only the server read it:

   ```sh
   gcloud secrets create phones-apple-key --project="$PROJECT" --replication-policy=automatic --data-file=AuthKey_XXXXXXXXXX.p8
   gcloud secrets add-iam-policy-binding phones-apple-key --project="$PROJECT" --role=roles/secretmanager.secretAccessor \
     --member="serviceAccount:phones-run@$PROJECT.iam.gserviceaccount.com"
   ```

3. Run `setup.sh base` again if the database was made before this existed: three more fields need no index.
4. Deploy. `/info` lists what is on under `social`.

If the key gets out, make a second one at Apple, add it as a new version of the secret with its new `PHONES_APPLE_KEY_ID`, deploy, and only then revoke the old one. It can end sign-ins of our app at Apple; it cannot sign anybody in here.

### Mail for reset codes

Off until these are there: the app then has no "Forgot password". [The guide](../docs/guides/demo-and-registration.md#password-reset-by-mail) has the rules.

1. At the mail service, confirm the domain that the mail comes from, and make a key that may only send.
2. The key goes straight into Google's secrets, never to GitHub. This asks for it without showing it:

   ```sh
   read -rs KEY && printf %s "$KEY" | gcloud secrets create phones-mail-password --project="$PROJECT" --replication-policy=automatic --data-file=-; unset KEY
   gcloud secrets add-iam-policy-binding phones-mail-password --project="$PROJECT" --role=roles/secretmanager.secretAccessor \
     --member="serviceAccount:phones-run@$PROJECT.iam.gserviceaccount.com"
   ```

3. In the same GitHub environment, `PHONES_SMTP_USER` as a secret, because at some services it is the key itself; and as variables `PHONES_SMTP_HOST`, `PHONES_SMTP_FROM` (`Name <address>`), and `PHONES_SMTP_PORT` if it is not 587.
4. Deploy. `/info` says `"password_reset": true`. Ask for a code for an account of your own and use it.

### Terms and privacy policy

`PHONES_TERMS_URL` and `PHONES_PRIVACY_URL`, as variables, both or neither, `https://`. From the next deploy sign-up asks for agreement and refuses without it. Put the pages online first.

## Set it up

```bash
gcloud auth login
DRY_RUN=1 ./cloudrun/setup.sh base    # read it
./cloudrun/setup.sh base
./cloudrun/setup.sh check
```

The changes to the database's fields go on for some minutes after the script is done: `gcloud firestore operations list`. Running `base` again is safe; the bindings and the rules are set to the same thing.

`./cloudrun/setup.sh protect` turns on point-in-time recovery (any minute of the last seven days) and a copy each day, kept for 14 days. Neither is ever within the free limits. Do it before the first real person has an account, not after.

## Deploy

Run the workflow **Deploy the hosted server for phones** on `main` and agree to it. The new version starts beside the old one and is asked what it is. Only when it answers well does everybody go to it. When it does not, the old one goes on and nothing has happened.

**Go back:** the end of the workflow's log has the command, with the version that ran before. It takes seconds. The database has no versions of its own to go back to, so a version that stores something in a new way must be able to stand beside the old one.

## Look after it

```bash
gcloud run services logs read phones --region="$REGION" --project="$PROJECT" --limit=50
```

- **`MAIL_DAILY_LIMIT is reached`:** nobody gets a code until the time it names.
- **`finishing deletions`:** a deletion stopped halfway and failed again. It is tried at every start. The person already cannot be found.
- **Every caller has the same address in the log:** `TRUSTED_PROXIES` is wrong and all people share one limit. *To check* at the first deploy: ask once from a phone network and once from home, and see both addresses.
- **A new signing secret** signs everybody out, voids every reset code and forgets every limit. Add a version to `phones-jwt-secret` and deploy.

## Put the database back

A restore never writes over a database. It makes a new one beside it, and the server is then pointed there.

1. **Stop the damage.** If the server is writing something wrong, go back to the version before.
2. **Make the new database.** Choose one, with `NEW` a name such as `restored-1`:

   ```bash
   # a minute of the last seven days
   gcloud firestore databases clone --project="$PROJECT" --destination-database="$NEW" \
     --source-database="projects/$PROJECT/databases/(default)" --snapshot-time=2026-01-31T09:00:00.00Z
   # or a daily copy, also when the database itself is gone
   gcloud firestore backups list --project="$PROJECT" --format='table(name, snapshotTime, state)'
   gcloud firestore databases restore --project="$PROJECT" --source-backup=NAME --destination-database="$NEW"
   ```

3. **Give it what a copy does not have:** the server's role, the rules and the time-to-live. `DATABASE="$NEW" ./cloudrun/setup.sh database`, and `protect` for its own copies.
4. **Delete again who had left.** A copy brings back people who deleted their account after it was made. The server's log names them by number and is kept for 30 days:

   ```bash
   gcloud logging read 'resource.labels.service_name="phones" AND textPayload:"deleted account"' \
     --project="$PROJECT" --freshness=15d --format='value(textPayload)' | grep -o '[0-9]*$' | sort -u > /tmp/left
   ```

5. **Tell the phones.** What was sent after the copy was made is on the phones and not on the server. This deletes the people of step 4 and makes every phone offer all it has at its next visit. It writes once for each account:

   ```bash
   (cd backend && TAGS=firestore sh build.sh)
   gcloud auth application-default login
   FIRESTORE_PROJECT="$PROJECT" FIRESTORE_DATABASE="$NEW" ./backend/lyftr-api sync-restored $(cat /tmp/left)
   ```

6. **Send everybody there.** Set the secret `PHONES_DATABASE` to the new name and run the deploy workflow.
7. Keep the old database until you are sure. It has delete protection.

What does not come back: accounts made after the copy, and a password or address changed after it. A sign-in that was ended after the copy counts again until it runs out, so if the reason for the restore was a theft, make a new signing secret too. People whose phone was renewed after the copy sign in again; their data is on the phone.

**Rehearse it** with made-up people before the first real one, and note how long each step took: make an account, let a phone send, restore to the minute before the last thing it sent, do steps 3 to 6, and see that the last thing comes back from the phone. Then delete the made-up people and the extra database.

## Before the public may come in

Each of these is a decision, not a step to run on the way:

- `gcloud run services add-iam-policy-binding phones --member=allUsers --role=roles/run.invoker` opens it.
- The app needs an address that we can take elsewhere. Google's own address for the service cannot move.
- A mail server for reset codes, terms and a privacy policy (`TERMS_URL`, `PRIVACY_URL`), and `protect`.
- An alarm on the bill. Google has no limit that stops it; what holds it down is two servers at most and the limits on each account.
