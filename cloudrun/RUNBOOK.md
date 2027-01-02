# The hosted server for phones: runbook

One small server program on Google Cloud Run and one Firestore database behind it. The program holds nothing: it sleeps when nobody asks, up to two of it run at once, and it can be thrown away at any time. Everything that matters is in the database.

The setup and the deploys have run on Google since 2026-12-27. Not every section has: what is marked *to check* is taken from documentation and must be seen to be true the first time, and [Selling Pro](#selling-pro) and [When somebody asks for their data](#when-somebody-asks-for-their-data) were tried against stand-ins and the Firestore emulator only.

This repository is public. The names of the project, its number, the addresses of the service and the accounts do not belong in it, in an issue or in a log.

## What is there

| Thing | Name | Who may use it |
|---|---|---|
| Service | `phones` | Private until `setup.sh open`. At most 2 running, none kept awake |
| Database | `(default)`, or another name after a restore | The server's account only, and the owner of the project. Rules turn every phone and browser away |
| Secret | `phones-jwt-secret` | The server's account only |
| More secrets, each only where it is used | `phones-apple-key`, `phones-smtp-password`, `phones-revenuecat-key`, `phones-firebase-key` | The server's account only |
| Images | `phones` | The deploy account writes. The five newest are kept |
| Server's account | `phones-run` | One role, on this one database, and to read its secrets |
| Deploy account | `phones-deploy` | To store an image, deploy this service and ask it. It cannot make the service public, read the database or see the secret |

No account has a key file. GitHub vouches for the deploy workflow, and Google accepts that only for this repository, the branch `main` and the environment `phones`.

## What must be set

On the machine of the owner, for the scripts: `PROJECT`, `REGION`, `GITHUB_REPOSITORY_ID` (`gh api repos/OWNER/NAME --jq .id`) and, after a restore, `DATABASE`.

In GitHub, an environment named `phones` that only `main` may use, with the owner as required reviewer. In it, as **secrets**, because GitHub blots secrets out of the public logs and not variables: `PHONES_PROJECT`, `PHONES_REGION`, `PHONES_IDENTITY_PROVIDER` (`projects/NUMBER/locations/global/workloadIdentityPools/github/providers/phones`), `PHONES_DEPLOY_ACCOUNT` (the full address of `phones-deploy`), and `PHONES_DATABASE` only after a restore. The secret `PHONES_INVITE_CODE`, while only invited people may make an account ([below](#open-the-server)): 16 or more letters, digits, `-` or `_`. It is a secret, never a variable. As a variable: `PHONES_REGISTRATION`, `open` or `closed`. Unset is `closed`. And `PHONES_ACCOUNT_LOGIN`, `own` (the server keeps the passwords) or `firebase` ([below](#passwords-with-firebase)); it has no default and a deploy without it stops. A deploy also stops when it differs from what the running server has, unless the workflow is run with *switch_account_login* ticked (`ACCOUNT_LOGIN_SWITCH=1` for the script by hand). The script prints the names of the settings, never their values.

A deploy stops when the running server has an invite code and this one would not (`PHONES_REALLY_OPEN=1` says that it is meant), and when registration is `open` with no invite code and not both `PHONES_TERMS_URL` and `PHONES_PRIVACY_URL` (`PHONES_OPEN_WITHOUT_TERMS=1`).

### What a day may cost

Numbers a day, as variables; unset is the number here, `0` turns one off ([what they count](../docs/guides/demo-and-registration.md#what-a-day-may-cost)). Half can happen at once, the rest through the day.

| Variable | Unset | Counts |
|---|---|---|
| `PHONES_SIGNUP_DAILY_LIMIT` | 200 | new accounts in all |
| `PHONES_SIGNUP_NETWORK_DAILY_LIMIT` | 20 | new accounts from one network |
| `PHONES_SYNC_READ_DAILY_LIMIT` | 6000 | parcels read for the phones of one account |
| `PHONES_EXPORT_DAILY_LIMIT` | 6 | exports of one account |
| `PHONES_PHOTO_UPLOAD_DAILY_LIMIT` | 60 | photos one account puts there, only with [Photos](#photos) on |

A parcel is what one visit of a phone stored, and older ones are put together into parcels of 64 KB. Reading a whole account of a heavy user (about 15,000 entries, 8 MB) takes at most about 330: 128 put together and up to 200 not yet. So 6000 lets such a person read all of it 9 times at once and 18 times in a day, and the largest account the server holds (about 1200) twice at once. A reinstall and three new phones are about 1300; a day of training, read by three other phones, a few hundred. One account that reads all it may costs about an eighth of Firestore's free reads of a day. Only an account that was made counts against the first two.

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

### Selling Pro

Off until `PHONES_SHOP` is `1`, and a deploy without it is as before. [The guide](../docs/guides/demo-and-registration.md#pro-the-routine-limit-and-the-shop) has the rules. Three things are switched on here: the shop itself (without it the server tells the apps that it is closed), every account gets the random id that the payment company, RevenueCat, knows it by (`shop_id`), and the apps are told what is free without Pro. Accounts made from a day you name keep at most three programs and seven exercises of their own; the other free limits are for every account without Pro. The prices and products are not here: they are in App Store Connect and RevenueCat.

In this order. The key comes before the project id: a deploy that names a secret without a value is refused by Google, and the old version goes on.

1. **Make the place for the key.** `./cloudrun/setup.sh shop` makes the secret `phones-revenuecat-key`, empty, and lets only the server read it. `DRY_RUN=1` in front shows it first.
2. **Make the key at RevenueCat** (*to check*: the names on its screens). In the project, *API keys*, a new **secret** key of **version 2**. Give it one permission, to read and write customers (`customer_information:customers:read_write`), and nothing else. It is for deleting the customer of a deleted account. It is not the public key that goes into the app.
3. **Type the key in yourself.** This asks for it and shows nothing, on screen or in the shell's history:

   ```bash
   read -rsp 'RevenueCat key: ' P && printf %s "$P" | gcloud secrets versions add phones-revenuecat-key --project="$PROJECT" --data-file=- ; unset P
   ```

4. **In the GitHub environment `phones`:** the secret `PHONES_REVENUECAT_PROJECT_ID` (at RevenueCat, *Project settings*); the variables `PHONES_SHOP=1` and `PHONES_ROUTINE_LIMIT_FROM`, the day of the launch such as `2030-01-31`. It begins at midnight UTC. Accounts made before it never get a limit; without the variable nobody does. The key itself never goes to GitHub.
   Only to change a limit: the variables below. Nothing needs to be set for the usual ones.

   | Variable | Free without it |
   |---|---|
   | `PHONES_FREE_PROGRAMS` | 3 programs of their own |
   | `PHONES_FREE_EXERCISES` | 7 exercises of their own |
   | `PHONES_FREE_SCANS_A_DAY` | 3 barcodes a day |
   | `PHONES_FREE_CHART_MONTHS` | 3 months of charts |
   | `PHONES_FREE_SUGGESTIONS` | 3 suggested weights in all |
   | `PHONES_FREE_CHANGED_WEEKS` | 2 changed weeks in all |
   | `PHONES_FREE_MUSCLE_MAP` | `week`; may be `month` |

   Each is a number from 1 to 1000, or `none` for no limit. The app needs no update: a phone hears the new ones when it next renews its session, within about an hour of use, and keeps the last answer while it is offline. Change the limits that the site and the App Store text name at the same time.
5. **Deploy.** The script prints the names `SHOP`, `ROUTINE_LIMIT_FROM` and `REVENUECAT_PROJECT_ID`. `WARNING: SHOP without REVENUECAT_PROJECT_ID` means that step 4 is not done.
6. **See that it is right,** with an account of your own made after the launch day: the app stops at a fourth routine and shows the Pro page. Then delete that account and read the log. A line that ends in `its customer to be forgotten later:` and a reason means that the key, its permission or the project id is wrong; it is tried again at every start and about every hour while the server is in use. Without such a line the customer goes from RevenueCat, which may take a while.

**A new key:** make it at RevenueCat, do step 3, deploy, and only then take the old one away.

**Switch it off again:** set `PHONES_SHOP=0` and deploy. The other settings may stay. That closes the shop:

- `/info` then says `"shop_closed": true`. See it: `curl -s https://app.example.com/api/v1/info`. A phone asks when the app is opened or comes back to the front (at most every 10 minutes) and each time the Pro page opens.
- The app then shows no price, nothing to buy and no offer of Pro, and nobody has a limit. The Pro page says that Pro is not on sale.
- Who has Pro keeps it, with *Manage subscription*. *Restore purchase* stays for everybody. A goal or a changed week that was begun goes on, also without Pro. A purchase that is running finishes.
- **A phone that hears nothing keeps the last answer.** One without a network sells on until it hears from us, and an app from before this switch never listens. To be sure that nobody can buy, also take the products off sale in App Store Connect.
- Phones on a server of one's own do not ask us and are not touched. Their sales end only in App Store Connect.
- **Opened again** (`PHONES_SHOP=1`), phones hear it in the same way. An account made while it was closed then asks for its `shop_id` by itself.
- **Going back to an image from before the switch (`322d8c71`) does not open it.** That server says nothing of the shop, so phones that heard "closed" stay closed until a newer one says "open".
- It cancels no subscription and pays nothing back. People cancel at Apple.
- Leave the project id and the key where they are. While they are there, whoever deletes their account is still deleted at RevenueCat; without them that waits.

### Photos

**UNTRIED on Google.** Tried against the Firestore emulator and stand-ins only.

The photos people put on their own exercises go with their account, so that a new phone has them. Off until `PHONES_PHOTOS` is `1`, and a deploy without it is as before. Each photo is two documents under the account, a small one and one of at most 900 KB; an account holds at most 200.

In this order, and the order matters:

1. **Set the database's fields again:** `DRY_RUN=1 ./cloudrun/setup.sh base`, read it, then without `DRY_RUN`. The new fields need no index. Wait until `gcloud firestore operations list` shows them done. It goes first: an indexed field holds at most 1500 bytes, and a photo written before is refused or costs an index.
2. **Deploy this version with photos off.** Nothing is set for it.
3. **Then set the variable `PHONES_PHOTOS=1` in the environment `phones` and deploy again.** `curl -s https://app.example.com/api/v1/info` then says `"phone_photos": true`.

**Why two deploys:** the version before does not know the photos. An account deleted by it would leave its photos behind, and nothing would ever remove them. After step 2, going back from step 3 lands on a version that does know them. **Once photos are on, never go back past this version.** To stop them, set `PHONES_PHOTOS=0` and deploy: no new photo is taken, and those there are can still be read and removed.

**Deleting an account** removes its photos with everything else; one that stops halfway is finished at the next start or hourly round. `delete-account --dry-run` names how many there are, and the export holds them.

**Copies keep them longer.** With `setup.sh protect`, a photo that was removed, or whose account was deleted, is still in point-in-time recovery for 7 days and in the daily copies for 14.

**After a restore** every phone gets a new epoch, cleans up what no entry of its names any more and sends again what it holds. A photo that is on no phone and was added after the copy is gone.

**Costs:**

An estimate from the price pages of January 2027, not a bill. Taken for an account: 5 photos of 400 KB in both sizes, so 2 MB, and each photo fetched once a month.

| | 1,000 accounts (2 GB) | 10,000 accounts (20 GB) |
|---|---|---|
| Stored, $0.15 a GiB and month | $0.30 | $3.00 |
| Point-in-time recovery, at most as much again | $0.30 | $3.00 |
| 14 daily copies, $0.03 a GiB and month each | $0.84 | $8.40 |
| Sent to phones, $0.12 a GiB | $0.24 | $2.40 |
| **A month, about** | **$1.70** | **$17** |

Reads and writes are cents. An account filled to the limit (200 photos of 900 KB, 180 MB) costs about $0.13 a month to keep. The same 20 GB in a Cloud Storage bucket is about $0.40 a month, but needs its own rights, its own deletion and its own copies; worth it from some tens of thousands of accounts. Prices: [Firestore](https://cloud.google.com/firestore/pricing), [Cloud Run](https://cloud.google.com/run/pricing), [Cloud Storage](https://cloud.google.com/storage/pricing).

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
- *Sign-in method*, *Add new provider*, only those the server will offer: *Google* (*Enable*, a support email; under *Safelist client IDs from external projects* the app's iOS and Android client IDs; note the *Web client ID* under *Web SDK configuration*) and *Apple* (the app's bundle ID). For Apple, the provider's `clientId` must be the app's bundle ID as well, not only listed in `appleSignInConfig.bundleIds`: with `bundleIds` alone every sign-in with Apple is refused with `audience does not match`. `check-firebase.sh` (next step) reads it and fails where it is not so.
- *Settings*, *User account linking*: *Create multiple accounts for each identity provider*. Without it a Google sign-in can take over somebody's password account.
- *Settings*, *User actions*: turn *Email enumeration protection* on. Leave *Enable create (sign-up)* and *Enable delete* on for now.
- Leave *Templates* as it is: nothing there is used.

**4. First check, sign-up on.** It acts as the server, which needs a permission of yours that you take away again in step 7:

```bash
gcloud iam service-accounts add-iam-policy-binding "phones-run@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" \
  --member="user:YOUR-ADDRESS" --role=roles/iam.serviceAccountTokenCreator
PROJECT="$PROJECT" SERVER_ACCOUNT="phones-run@$PROJECT.iam.gserviceaccount.com" OWN_MAIL=1 GOOGLE_AUDIENCE=the-web-client-id APPLE_BUNDLE_ID=the-app-bundle-id ./cloudrun/check-firebase.sh
```

`GOOGLE_AUDIENCE=none` without Google sign-in, `APPLE_BUNDLE_ID=none` without Apple's. It makes test users and deletes them. Expected now: steps 1, 2 and 4 `ok`, step 3 `FAIL` (sign-up is still on) and step 5 `FAIL` (the key is still open). If step 1 or 2 is refused, see *A call without a key is refused* at the end of these steps.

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

**10. Opening is a decision of its own**, under [Open the server](#open-the-server). Until then a mailed link opens for nobody but through the proxy.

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

**Go back:** the end of the workflow's log names the version that ran before. It takes seconds:

```sh
PROJECT=… REGION=… ./cloudrun/setup.sh back phones-00001-abc
```

**Not with `gcloud run services update-traffic`:** an earlier version may have no invite code and no daily limits, and on a public service everybody could then make accounts. `back` refuses that. `setup.sh check` says `WRONG` when a version that everybody can ask has registration on and neither an invite code nor `REALLY_OPEN`. The database has no versions of its own to go back to, so a version that stores something in a new way must be able to stand beside the old one.

## Look after it

```bash
gcloud run services logs read phones --region="$REGION" --project="$PROJECT" --limit=50
```

- **`MAIL_DAILY_LIMIT is reached`:** nobody gets a code until the time it names.
- **`the shared part of MAIL_DAILY_LIMIT is nearly used`** (with Firebase): soon only a place an account has signed in from gets a code. Many of these mean somebody is asking on purpose, or the limit is too low.
- **`Google takes no more sign-ins for an address`:** Google has locked an address after many wrong passwords. Its owner is told the password is wrong until that ends.
- **`SIGNUP_DAILY_LIMIT is reached`** (or `SIGNUP_NETWORK_…`, `SYNC_READ_…`): see [What a day may cost](#what-a-day-may-cost). Many of the first mean somebody is making accounts on purpose.
- **`finishing deletions`:** a deletion stopped halfway and failed again, or a deleted account's customer could not be deleted at RevenueCat (then it says how many). It is tried at every start and every hour. The person already cannot be found.
- **Every caller has the same address in the log:** `TRUSTED_PROXIES` is wrong and all people share one limit ([Whose address](#whose-address)). *To check* at the first deploy: ask once from a phone network and once from home, and see both addresses.
- **A new signing secret** signs everybody out, voids every reset code and forgets every limit. Add a version to `phones-jwt-secret` and deploy.

## When somebody asks for their data

For "send me my data" and "delete my account" from somebody who cannot get into the app. Who can, does both in *Settings*, *Account*; say so first.

**They do not know the address?** Who signed in with Apple and hid theirs has one that ends in `@privaterelay.appleid.com`. They find it in the app under *Settings*, *Account*, or on their iPhone in *Settings*, their name, *Sign in with Apple*, Lyftr. A mail from their own address does not come from it, so the rule below cannot be met: ask them to do it in the app, signed in with Apple. That needs no address.

**Is it them?** Act only on a mail that comes from the address of the account, and answer only to that address. A sender can be forged, so for a deletion write to the address first and wait for the answer from it. If they no longer have that address, there is no way to know: do not do it.

Once, on your own machine, in the repository at the version that is deployed:

```bash
(cd backend && TAGS=firestore sh build.sh)
gcloud auth application-default login
: "${PROJECT:?}" "${REGION:?}"
gcloud run services describe phones --region="$REGION" --project="$PROJECT" --format=json \
  | jq -r '.spec.template.spec.containers[0].env[] | select(.name == "FIRESTORE_DATABASE" or .name == "ACCOUNT_LOGIN") | "\(.name)=\(.value)"'
```

The last one prints what the running server uses. `FIRESTORE_DATABASE` is another name after a restore. If `ACCOUNT_LOGIN` is not there, it is `own`. Put in those two values:

```bash
: "${PROJECT:?}"
export FIRESTORE_PROJECT="$PROJECT" FIRESTORE_DATABASE='(default)' ACCOUNT_LOGIN=firebase
```

The commands refuse to guess any of the three. An account that signs in with Apple or Google is not deleted with `own`: were that the wrong word, its user at Google would stay there.

**Look.** The first line names the database that was read: it must be the one the server uses, or "no account found" means nothing. Then the account, how much it holds and what a deletion would do. Changes nothing:

```bash
./backend/lyftr-api delete-account --dry-run person@example.com
```

**Send the data.** The same file that the app's export gives. It never writes over a file:

```bash
./backend/lyftr-api export --email person@example.com --out lyftr-export.json
```

It begins with the address, the day the account was made and, where it is known, when its owner agreed to our terms. It ends with everything their phones sent; what never left a phone is only there. If the file has a `shop_id`, look the customer up by it in RevenueCat and add what was bought and when. Then delete the file from your machine.

**Delete the account.** Offer them the data first. This shows the same as the look, and deletes only after the address is typed exactly as it shows it:

```bash
./backend/lyftr-api delete-account person@example.com
```

- The account, its entries and its sign-ins are gone at once. Its users at Google's sign-in and its customer at RevenueCat are deleted by the server, since only the server may: when it next starts, or at the hourly round. The server only works while somebody asks it something, so a round that is due waits for the next request. `curl -s https://app.example.com/api/v1/info` is one.
- See it finished: the log says `finished deleting account NUMBER`.

  ```bash
  gcloud logging read 'resource.labels.service_name="phones" AND textPayload:"deleting account"' --project="$PROJECT" --freshness=1d --format='value(textPayload)'
  ```

- If the line is not there after an hour, ask `/info` again and look once more a minute later. Still not: look for a line with `finishing deletions`, which says why it failed. A deploy starts the server anew, and with that the deletion.
- **Keep the number and the day** for 14 days, not the address. If the database is put back from an older copy, this account must be deleted again (step 4 there).
- Tell the person: a subscription goes on until they cancel it at Apple; what is on their phone stays until they remove the app; who signed in with Apple can take Lyftr away under *Sign in with Apple* in their Apple Account; copies are gone after 14 days.

When done: `gcloud auth application-default revoke`, and `unset FIRESTORE_PROJECT FIRESTORE_DATABASE ACCOUNT_LOGIN`.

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
     --project="$PROJECT" --freshness=15d --format='value(textPayload)' | grep -oE 'deleted account [0-9]+' | grep -oE '[0-9]+' | sort -u > /tmp/left
   ```

   Add the numbers you kept from [deletions by hand](#when-somebody-asks-for-their-data).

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

## An address of our own

Firebase Hosting stands in front and sends every path to the service; it keeps no files. The domain is connected to the site in the console. `app.example.com` below stands for ours.

```bash
DRY_RUN=1 ./cloudrun/hosting.sh set   # read it
./cloudrun/hosting.sh set
./cloudrun/hosting.sh check
```

`SITE` names the Hosting site where it is not the project's own name. **Do not use `firebase deploy` for this:** it can make the service public by itself. `hosting.sh back` releases what was there before, `hosting.sh off` takes the site away ("Site Not Found"). Neither touches the address Google gave the service.

What it does to requests:

- **Time.** Hosting gives a request [60 seconds](https://firebase.google.com/docs/hosting/cloud-run). Cloud Run is told the same (`--timeout=60`), so nothing gets shorter. A sync answers a page of at most about 1 MB; an export is the longest answer.
- **Caching.** Every answer says `no-store` unless it may be kept; `smoke.sh` looks. Hosting puts `Authorization` in [`Vary`](https://firebase.google.com/docs/hosting/manage-cache) besides.
- **Cookies** are taken off except `__session`. We use none.
- **Host** is Google's address of the service. The server reads it nowhere: the address in a mailed link is the secret `PHONES_PUBLIC_URL`, which has to be ours. The only redirect the server makes (a slash too many) is relative.
- **Logs.** Leave Hosting's own request logs off: they would keep the address of the page for a new password, with its code (*to check*: nothing of this is in the exclusion of `setup.sh logs`).

## Open the server

In this order:

1. `./cloudrun/setup.sh protect`. The mail server, the terms and the privacy policy are set (above). An alert on the bill: Google has no limit that stops it.
2. In the GitHub environment: the secret `PHONES_INVITE_CODE` (`openssl rand -hex 16`), `PHONES_REGISTRATION=open`, and the secret `PHONES_PUBLIC_URL=https://app.example.com`.
3. Run the deploy workflow. The server is still private.
4. `./cloudrun/hosting.sh set`, then `check`. Until the next step the address answers 403.
5. `./cloudrun/setup.sh open`. **This lets everybody on the internet reach the server.** It refuses unless every version that can be asked has an invite code, or `REALLY_OPEN` (`PHONES_REALLY_OPEN=1`, for the day when anybody may make an account).
6. See that it is right, below.
7. Do [Whose address](#whose-address). **Invite nobody until `PHONES_BEHIND_HOSTING=1` is on and checked.**

### See that it is right

```bash
read -rsp 'Invite code: ' INVITE_CODE && echo && export INVITE_CODE
SMOKE_ACCOUNT=1 ./cloudrun/smoke.sh https://app.example.com main-THE-WHOLE-COMMIT-SHA
curl -s -w ' %{http_code}\n' https://app.example.com/api/v1/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"nobody@local.test","password":"not a password 1","consent":true}'   # INVITE_CODE_INVALID 403
unset INVITE_CODE
./cloudrun/setup.sh check   # says that the service is open to the public
```

The first makes an account, signs in and deletes it: that also shows that `Authorization` and the body of a `DELETE` get through Hosting. Then ask for a reset mail for an account of your own, see that the link in it is at `app.example.com`, open it, and see that step 9's `gcloud logging read` of `/account/action` prints nothing.

### Whose address

The limits count each caller by address. At Google's address of the service, Cloud Run adds the caller's own at the end of `X-Forwarded-For`, and a forged one before it is passed over. Through Hosting the last one is one of Google's, and **neither Google nor Firebase writes down what stands before it**. So until `PHONES_BEHIND_HOSTING=1`, everybody who comes through Hosting is counted as a few addresses of Google's and shares their limits, but nobody can make one up.

**While it is off, one stranger can shut out everybody who comes through Hosting.** Signing in, renewing a session and signing up each have 10 tries at once and then 10 a minute for an address. A stranger who sends one a second empties them for Google's few addresses, and nobody behind them can sign in or renew until the stranger stops. Others have seen Hosting send the visitor's address just before its own and drop a forged one; look before relying on it.

1. Find your own public address. Then ask, and read what the server took you for:

   ```bash
   curl -s -o /dev/null -H 'X-Forwarded-For: 203.0.113.7' https://app.example.com/api/v1/info
   gcloud run services logs read phones --region="$REGION" --project="$PROJECT" --limit=20 | grep /api/v1/info
   ```

   An address of Google's (`142.250…`, `66.249…`) is what is expected here.
2. Set the variable `PHONES_BEHIND_HOSTING=1`, deploy, and ask again, from home and from a phone network. **Each time the log must show your own address.**
   - `203.0.113.7`: a caller can make up an address. Take the variable away and deploy.
   - Still Google's: Hosting uses an address that is not in the list in `deploy.sh`. Look it up in [goog.json](https://www.gstatic.com/ipranges/goog.json); add its range only if it is not in [cloud.json](https://www.gstatic.com/ipranges/cloud.json), which is rented to Google's customers.
3. The same `curl` at Google's address of the service must show your own too.

**If the check fails**, leave the variable off, invite nobody, and **keep our own address**: it is what the app is built with and what the mailed links name. Never give the app Google's address instead, which cannot move. Change what stands behind our domain; the app and the server's `PHONES_PUBLIC_URL` stay as they are.

- A [global external Application Load Balancer](https://docs.cloud.google.com/load-balancing/docs/https) in front of the service. Google recommends it and writes down what it sends: the caller's address and its own at the end of `X-Forwarded-For`. Its address then has to be trusted in `deploy.sh`, a small change. MONEY: it is billed by the hour, used or not (*to check* the price).
- A [Cloud Run domain mapping](https://docs.cloud.google.com/run/docs/mapping-custom-domains). Free and nothing to change in the server, as requests come as at Google's address (*to check* with the `curl` above). But Google calls it a preview that is not for production, and only some regions have it.

What is left: who sends from Google's own addresses (not a rented server; Google's own services) can name another address at Google's address of the service. The limits per account and per day still hold.

### Close it again

```bash
./cloudrun/setup.sh close
```

The command takes seconds; Google holds to it [typically after 2 minutes, sometimes 7 or more](https://cloud.google.com/iam/docs/access-change-propagation). **If that is too long**, shut the network too, which closes both addresses:

```bash
gcloud run services update phones --region="$REGION" --project="$PROJECT" --ingress=internal
```

*To check:* how long each takes; time them at the first opening. Undo the second with `--ingress=all` before the next deploy, which could not ask its new version. To stop only new accounts, set `PHONES_REGISTRATION=closed` and deploy.

### The first day

```bash
# who signed up, and who was refused
gcloud logging read 'resource.labels.service_name="phones" AND httpRequest.requestUrl:"/api/v1/auth/register"' \
  --project="$PROJECT" --freshness=1d --format='value(timestamp,httpRequest.status)'
# everything refused or broken, by status
gcloud logging read 'resource.labels.service_name="phones" AND httpRequest.status>=400' \
  --project="$PROJECT" --freshness=1d --format='value(httpRequest.status)' | sort | uniq -c
gcloud logging read 'resource.labels.service_name="phones" AND textPayload:"WARNING"' --project="$PROJECT" --freshness=1d
```

`201` is a new account, `403` a wrong invite code, `429` a limit, `503` a server busy with other syncs. Cost: the billing reports of the project; under Firestore, *Usage*, the reads and writes of the day; in the Firebase console, what Hosting sent; at the mail service, the mails of the day.
