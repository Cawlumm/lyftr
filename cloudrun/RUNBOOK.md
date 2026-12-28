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

In GitHub, an environment named `phones` that only `main` may use, with the owner as required reviewer. In it, as **secrets**, because GitHub blots secrets out of the public logs and not variables: `PHONES_PROJECT`, `PHONES_REGION`, `PHONES_IDENTITY_PROVIDER` (`projects/NUMBER/locations/global/workloadIdentityPools/github/providers/phones`), `PHONES_DEPLOY_ACCOUNT` (the full address of `phones-deploy`), and `PHONES_DATABASE` only after a restore. As a variable: `PHONES_REGISTRATION`, `open` or `closed`. Unset is `closed`. And `PHONES_ACCOUNT_LOGIN`, `own` (the server keeps the passwords) or `firebase` ([below](#passwords-with-firebase)); it has no default and a deploy without it stops. A deploy also stops when it differs from what the running server has, unless the workflow is run with *switch_account_login* ticked (`ACCOUNT_LOGIN_SWITCH=1` for the script by hand). The script prints the names of the settings, never their values.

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
   read -rs KEY && printf %s "$KEY" | gcloud secrets create phones-smtp-password --project="$PROJECT" --replication-policy=automatic --data-file=-; unset KEY
   gcloud secrets add-iam-policy-binding phones-smtp-password --project="$PROJECT" --role=roles/secretmanager.secretAccessor \
     --member="serviceAccount:phones-run@$PROJECT.iam.gserviceaccount.com"
   ```

3. In the same GitHub environment, as secrets `PHONES_SMTP_USER`, because at some services it is the key itself, and `PHONES_SMTP_FROM` (`Name <address>`), so that the public log does not show it; as variables `PHONES_SMTP_HOST`, and `PHONES_SMTP_PORT` if it is not 587.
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

## Passwords with Firebase

Only with `ACCOUNT_LOGIN=firebase` ([the guide](../docs/guides/demo-and-registration.md#passwords-at-firebase)). Do *Set it up* above first.

Google keeps the passwords; **this server mails the link for a new one**, through a mail service. It has to: Google refuses to change where the link of its own mail leads (tried on a real project on 2026-12-27: the console does nothing, and the Admin API answers `400 EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`; other new projects report the same). Google's own page would set the password without this server hearing of it, and cannot work at all once the key is closed (step 5).

Also seen that day on the real project: every call the server makes works without an API key (a sign-in took 351 ms), a reset link comes back without a mail and its code can be checked and used, sign-up by clients is off, and the closed browser key refuses a stranger. **The rest here has not been tried there**, and names on the screens that nobody has seen yet are *to check*.

Do the steps in this order. Each costs nothing and leaves the server private, except where a line in capitals says otherwise.

**1. The server's role.** `./cloudrun/setup.sh firebase` turns on the Identity Toolkit API, gives `phones-run` a role of its own (`phonesAuth`, with `firebaseauth.users.create`, `get`, `update`, `delete` and `sendEmail`) and keeps the page for a new password out of Google's request log.

**2. Firebase on the project**, at `console.firebase.google.com`:

- *Create a project*, then *Add Firebase to Google Cloud project*, and pick the project. Turn Google Analytics off.
- MONEY: a project with a billing account is on the *Blaze* plan. Sign-in by email, Apple and Google is free up to 50,000 people a month and billed above that.
- Never click *Upgrade to Identity Platform* and never turn on *Phone*: both can cost money.

**3. Authentication** (in the left menu), *Get started*:

- *Sign-in method*: *Email/Password*, *Enable*. Leave *Email link (passwordless sign-in)* off.
- *Sign-in method*, *Add new provider*, only those the server will offer: *Google* (*Enable*, a support email; under *Safelist client IDs from external projects* the app's iOS and Android client IDs; note the *Web client ID* under *Web SDK configuration*) and *Apple* (the app's bundle ID).
- *Settings*, *User account linking*: *Create multiple accounts for each identity provider*. Without it a Google sign-in can take over somebody's password account.
- *Settings*, *User actions*: turn *Email enumeration protection* on. Leave *Enable create (sign-up)* and *Enable delete* on for now.
- Leave *Templates* as it is: nothing there is used.

**4. First check, sign-up on.** It acts as the server, which needs a permission of yours that you take away again in step 7:

```bash
gcloud iam service-accounts add-iam-policy-binding "phones-run@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" \
  --member="user:YOUR-ADDRESS" --role=roles/iam.serviceAccountTokenCreator
PROJECT="$PROJECT" SERVER_ACCOUNT="phones-run@$PROJECT.iam.gserviceaccount.com" OWN_MAIL=1 GOOGLE_AUDIENCE=the-web-client-id ./cloudrun/check-firebase.sh
```

`GOOGLE_AUDIENCE=none` without Google sign-in. It makes test users and deletes them. Expected now: steps 1, 2 and 4 `ok`, step 3 `FAIL` (sign-up is still on) and step 5 `FAIL` (the key is still open). If step 1 or 2 is refused, see *A call without a key is refused* at the end of these steps.

**5. Close the key in the mail.** Our mail holds no key, but Google puts this one into its own links and it counts as public. At `console.cloud.google.com`, *APIs & Services*, *Credentials*, *API keys*, *Browser key (auto created by Firebase)*: under *API restrictions* choose *Restrict key* and only *Firebase Installations API*, *Save*. Do the same with every other key listed. Wait five minutes.

**6. Sign-up off, second check.** *Authentication*, *Settings*, *User actions*: turn *Enable create (sign-up)* and *Enable delete* off. Run the same command again. It must end with `all tried, all as it should be`.

If step 4 of the script now says a first sign-in with Google is refused: turn *Enable create (sign-up)* on again and run with `SIGNUP_STAYS_ON=1`. That is safe as long as step 5 of the script holds: no key outside the server reaches Google's sign-up, and a user made there has no account here. If the script could not make a token for that step, try a first sign-in with the app in step 9, with sign-up off, and do the same if it is refused.

**7. Take your permission away:** the command of step 4 with `remove-iam-policy-binding`.

**8. The mail service.** `./cloudrun/setup.sh mail` makes the secret `phones-smtp-password`, empty, and lets `phones-run` read it (skip it if the secret was made under *Mail for reset codes* above). Then, at the service chosen below:

- Make the account. MONEY: the free amount ends somewhere; do not add a card unless you want to pay.
- Add a domain you own, best a part of it such as `mail.example.com`, and put the records it shows at your DNS host: DKIM, and SPF with an MX for bounces. Add a DMARC record (`_dmarc`, `v=DMARC1; p=none`). Wait until it says verified. MONEY: a domain costs every year, if you have none yet.
- Leave **open tracking and click tracking off**. Click tracking sends the link, with the code that sets the password, through the service's own redirect.
- Make a key that may only send. It is the SMTP password. Put it in the secret without it showing on screen or in the shell's history:

```bash
read -rsp 'SMTP password: ' P && printf %s "$P" | gcloud secrets versions add phones-smtp-password --project="$PROJECT" --data-file=- ; unset P
```

In the GitHub environment `phones`: variables `PHONES_SMTP_HOST`, `PHONES_SMTP_PORT=587` and `PHONES_MAIL_DAILY_LIMIT` (the service's daily amount, 100 for Resend's free plan); secrets `PHONES_SMTP_USER` and `PHONES_SMTP_FROM` (`Lyftr <no-reply@mail.example.com>`). The link in the mail leads to the service's own address; the secret `PHONES_PUBLIC_URL` names another, such as a domain of our own.

**9. Deploy, still private.** In the same environment, as variables: `PHONES_ACCOUNT_LOGIN=firebase` (where the running server has `own`, tick *switch_account_login*) and, if offered, `PHONES_FIREBASE_PROVIDERS=apple,google`. Remove `PHONES_GOOGLE_CLIENT_IDS`. Run the deploy workflow. The server's log says at its start `password mail: this server mails the link`. To try it, `gcloud run services proxy phones --region="$REGION" --project="$PROJECT"` serves it at `http://localhost:8080`: ask for a reset mail (`curl -d '{"email":"you@example.com"}' -H 'Content-Type: application/json' http://localhost:8080/api/v1/auth/password/forgot`, for an account of your own), and open its link with the address before `/account/action` replaced by that one. Look at the mail: the link must not have been rewritten by the mail service. Then see that this prints nothing:

```bash
gcloud logging read 'httpRequest.requestUrl:"/account/action"' --project="$PROJECT" --freshness=1h
```

**10. THIS OPENS THE SERVER TO EVERYBODY** and is a decision of its own, under *Before the public may come in*. Until then a mailed link opens for nobody but through the proxy. To see once that an account can be made, after opening and with registration `open`: `SMOKE_ACCOUNT=1 ./cloudrun/smoke.sh https://… VERSION`.

**A call without a key is refused.** Make a second API key restricted to *Identity Toolkit API* only, which goes into no app and no mail. Put it in the secret `phones-firebase-key` as with Apple's key above, let `phones-run` read it, and set the variable `PHONES_FIREBASE_KEY=secret`.

### Which mail service

The server speaks plain SMTP, so any of these works and changing is four settings. Read on 2026-12-27; prices in US dollars.

| | Free | First paid | SMTP | DNS | Tracking off |
|---|---|---|---|---|---|
| [Resend](https://resend.com/pricing) | 3,000 a month, 100 a day | $20: 50,000 a month | yes, user `resend` | DKIM, SPF, MX (DMARC advised) | [off unless switched on](https://resend.com/docs/dashboard/domains/tracking) |
| [Amazon SES](https://aws.amazon.com/ses/pricing/) | no amount of its own, only new-account credits | $0.10 per 1,000, no monthly fee | yes, own SMTP credentials | 3 DKIM CNAMEs | off unless configured; a new account [sends only to verified addresses](https://docs.aws.amazon.com/ses/latest/dg/getting-started-sending.html) until Amazon agrees |
| [Postmark](https://postmarkapp.com/pricing) | 100 a month | $15: 10,000 a month | yes | DKIM, Return-Path CNAME | [off by default](https://postmarkapp.com/developer/user-guide/tracking-links) |
| [Brevo](https://www.brevo.com/pricing/) | 300 a day | about $9: 5,000 a month (*to check*) | yes | Brevo code, DKIM, DMARC | **no way found to switch click tracking off**: not for us |

**Pick: Resend.** The free amount is far above what resets need, tracking is off from the start, and nothing has to be asked for before it sends to anybody. Amazon SES is the one to move to if the mail ever outgrows it.

### A restore with Firebase

Google's users are not part of the database's copy and stay as they are today. After *Put the database back*:

- An account made after the copy is gone here. Its user at Google is removed by the next sign-up with that address.
- A password changed after the copy stays the new one. An address changed after it goes back to the old one at the next sign-in with the old one.
- A deleted account that came back is deleted again by step 4 and 5; its user at Google went when the person deleted it.

### Leaving Firebase

Passwords cannot be moved: Google's hashes are not ones this server can check. Everybody sets a new one.

1. Keep a list: `firebase auth:export users.json --project="$PROJECT"`. It holds addresses: keep it private and delete it after.
2. The server then mails codes itself, through the same mail service; its settings stay.
3. Set `PHONES_ACCOUNT_LOGIN=own` and run the deploy workflow with *switch_account_login* ticked. Phones that are signed in stay so.
4. People ask for a reset code (`POST /auth/password/forgot`) and set a password with it. Who used only Apple or Google does that too, and at the next sign-in with Apple or Google types it once.
5. Then delete the users in *Authentication*, *Users*, and remove the role `phonesAuth`.

## Deploy

Run the workflow **Deploy the hosted server for phones** on `main` and agree to it. The new version starts beside the old one and is asked what it is. Only when it answers well does everybody go to it. When it does not, the old one goes on and nothing has happened.

**Go back:** the end of the workflow's log has the command, with the version that ran before. It takes seconds. The database has no versions of its own to go back to, so a version that stores something in a new way must be able to stand beside the old one.

## Look after it

```bash
gcloud run services logs read phones --region="$REGION" --project="$PROJECT" --limit=50
```

- **`MAIL_DAILY_LIMIT is reached`:** nobody gets a code until the time it names.
- **`the shared part of MAIL_DAILY_LIMIT is nearly used`** (with Firebase): soon only a place an account has signed in from gets a code. Many of these mean somebody is asking on purpose, or the limit is too low.
- **`Google takes no more sign-ins for an address`:** Google has locked an address after many wrong passwords. Its owner is told the password is wrong until that ends.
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
