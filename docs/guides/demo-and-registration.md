# Demo mode and registration

- Demo account: `demo@lyftr.local` / `password123`, with a four-day upper/lower program, 10 weeks of workouts, weigh-ins and food, built by `backend/seed` with dates counted from now. **Seeded only when `DEMO_MODE` is on, and it is off by default everywhere, development included** (`ENV` itself defaults to `"development"`, so keying off it seeded a published password). Opt in with `DEMO_MODE=true go run .`; Compose passes `${DEMO_MODE:-false}`, `fly.toml` sets it true.
- The public demo is rebuilt at every start and hour by `lyftr-api demo-reset --delete-every-account` (`fly/reset.sh`). It **deletes every account**, so it refuses without `DEMO_MODE` and the flag; nothing else may call `seed.ResetDemo`. No stored copy of the database exists.
- The demo's sample data must end today or yesterday for a visitor from Honolulu to Kiribati: its account lives in UTC-10 for workouts and weigh-ins, and food is filled to the latest today anywhere (the history endpoint stops at the account's today on a demo). `seed/demo_data_test.go` holds this.
- The phone app always offers the demo button and brings its own server (`lib/demo.ts`): it probes the public demo, moves to it and signs in ([Server choice](server-choice.md)). On web, the same flag drives the demo button on the welcome and sign-in screens, exposed as `demo_mode` on `/api/v1/info` and read via `demoMode()` from `@lyftr/shared`. Never gate the button on `import.meta.env.DEV` — it is decided at build time.
- CI's e2e runs against the production default with **no** demo account; the suite registers its own throwaway user in `globalSetup`.
- `REGISTRATION` = `open` (default) | `first-user` | `closed`, enforced in `controllers/auth.go` before any hashing and advertised as `registration_open` on `/api/v1/info`. `first-user` re-counts inside the insert transaction (`stores.UserStore.CreateFirst`) — the handler's pre-check alone loses the race. An invalid value is a startup failure, never a fallback to open.

## Password reset by mail

`POST /auth/password/forgot` (`email`) and `POST /auth/password/reset` (`email`, `code`, `new_password`), in `controllers/password_reset.go`. Both routes and `"password_reset": true` on `/info` exist only when `SMTP_HOST` is set; half a mail configuration is a startup failure.

- **No answer tells whether an address has an account**, in words, status or time. The lookup, the code and the mail happen beside the answer, which always takes `forgotTime`. They are not left for after it: some hosts stop a server's processor as soon as it has answered. Every refused code answers `400 RESET_CODE_INVALID` after `resetFloor`, for whatever reason: wrong, run out, used, a database that failed while looking it up, or no account. A new reason gets the same answer.
- **A stranger who knows an address must not be able to keep its owner out.** So a code is long (ten letters and digits, 50 bits) instead of short with a count of wrong tries that anybody could use up; asking for another leaves the earlier ones working; and the limit that refuses a request is for the address from one place, never for the address alone. A code works for 15 minutes, once, and a reset takes all of them away. It is read in small letters too, with or without its dash.
- Only a keyed hash is stored. The hash holds the address and the password it was made for, so changing either voids the code without anybody having to delete it.
- Requests: 2 at once and then 1 an hour for an address from one place, 10 at once and 20 an hour from one place. Mail: 5 at once and 6 more a day for an account, 10 at once and 12 more a day for one place, 20 at once and 24 more a day for a wide IPv6 network (`middleware.Network`, a /48), and `MAIL_DAILY_LIMIT` (200) for the whole server. A mail not sent for this reason is logged and answered like the others; the log says `WARNING` when it is the server's limit, because then nobody gets a code. A mail the mail server refused, or that never reached it, does not count for the account and the server.
- A reset ends every session and signs nobody in. The demo account gets no mail.
- Logs name the user id, never the address or the code.

## Signing in with Apple or Google

`POST /auth/social` in `controllers/social.go`; what the providers say is checked in `backend/social`. Off by default: without `GOOGLE_CLIENT_IDS` or `APPLE_CLIENT_IDS` the route is not there and `"social"` on `/info` is empty. Half of Apple's settings is a startup failure.

**What is checked**, from the providers' pages as read on 2026-12-27. Read them again before changing `social.go`; do not go by memory.

- Signature with the provider's public keys, issuer, audience, expiry, nonce: Apple, [Verifying a user](https://developer.apple.com/documentation/signinwithapple/verifying-a-user) and the claims of its [identity token](https://developer.apple.com/documentation/signinwithapplejs/authorizationi/id_token) (`email_verified` is `true` or `"true"`). Google, [Authenticate with a backend server](https://developers.google.com/identity/sign-in/android/backend-auth) and [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) (the issuer comes with and without `https://`). Issuer, key address and `RS256` are as in [Apple's](https://appleid.apple.com/.well-known/openid-configuration) and [Google's](https://accounts.google.com/.well-known/openid-configuration) own configuration. Apple's page says "E256" for the signature, but its configuration and its keys say RS256.
- Keys are kept for as long as `Cache-Control` says, from an hour to a day. One nobody has heard of is fetched at most once a minute.
- Both say that `sub` is who somebody is and that an address may change. So **an account is found by provider and `sub`**, never by address.
- **The nonce is hashed.** The app gives the provider the SHA-256 of it and this server the nonce itself, so a token alone is of no use to whoever finds one. Both providers put into the token what they were given ([Apple](https://developer.apple.com/documentation/authenticationservices/asauthorizationopenidrequest/nonce), [Google](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation)). A token works once (`spend`). A refusal of `/auth/social` does not use it up here (with Firebase, one of Apple's is spent at Google): it can be sent again with the consent, the invite code or the password. In the place of the current password it is used up as soon as it is accepted, also when the change is then refused.

**Rules**

- **Never join an account because the address is the same**, however well the provider has confirmed it. Sign-up does not prove that an address is somebody's, so the account may have been made by a stranger who waits for its owner. The answer is `409 SOCIAL_ACCOUNT_EXISTS`; giving the password joins the two, and who does not know it sets a new one by mail first, which puts a stranger out.
- **A new password takes away every identity whose address is not the account's** (`accounts.Identity.Confirms`), whether it was set in the app, by mail or by the operator. Otherwise a stranger who made the account and moved it to the owner's address, or who knew the password for a while and joined a Google account of their own, is still in after the owner has set a new one. In the app, the provider that vouched for the change stays. The price: somebody whose address is not the one at the provider, and who changes the password with the old one or by mail, signs in with it from then on. If that was Apple, Apple is not told, then or when the account is deleted, so the app should say what was unlinked (`GET /me/sign-in` before and after). Their Apple or Google button makes a new account if the address is another one.
- A new account needs what `/auth/register` asks for (`mayRegister`), and an address the provider has confirmed. Apple's hidden addresses are ordinary ones. To mail to them, [the sending domain must be registered with Apple](https://developer.apple.com/documentation/signinwithapple/communicating-using-the-private-email-relay-service).
- An account without a password has `accounts.NoPassword()` in the place of the hash, which nothing matches. It is another one for each account, so comparing hashes still shows a change. Never store `""`.
- Changing the password, setting a first one, changing the address and deleting take `social`, a sign-in of the last ten minutes, instead of the password (`vouches`). It must be one of this account's.
- **Deleting tells Apple**, which [asks for it](https://developer.apple.com/support/offering-account-deletion-in-your-app/). The app signs in once more and sends the `authorization_code`, which works once and for five minutes; the server gets a token for it and [revokes](https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens) that. **No token of Apple's is stored.** Without a code, or when Apple does not answer, the account goes all the same and the answer says `"apple_revoked": false`: the app then tells the person where to do it themselves, as [Apple's note](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple) says. `delete-account` on the command line cannot tell Apple.
- **The app offers this only on the server its client ids belong to**, never because `/info` of some server says so. A token and its nonce, sent to a stranger's server, would let that server sign in on ours.

**Not there:** joining a second provider from inside the app, taking one away, Apple's messages to our server about people who left there, and Apple in a browser or on Android with a return address (`redirect_uri`): signing in works, but Apple may refuse the code at deletion.

**What the settings are.** `GOOGLE_CLIENT_IDS`: the client ids whose tokens count, with commas. The Android app asks with the id of the *web* client, so that one is always among them. `APPLE_CLIENT_IDS`: the app's bundle id, and a Services ID if there is one. `APPLE_TEAM_ID` and `APPLE_KEY_ID`: ten characters each. `APPLE_PRIVATE_KEY`: the content of the `.p8` file, the only secret of these ([how it is used](https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret)).

## Accounts and the database

- **`accounts.Store` is all that may depend on a database.** `accounts/contract_test.go` says what each side must do and runs against all of them. A new side is added to `eachStore` first. Rules that must be the same on every side (rotation of a refresh token, how long a code works, limits) are in `accounts/rules.go`, not in a side.
- An account's id never changes and is never used again, also when the database is replaced by another kind: a phone names what it keeps after it. It is at most 2^53-1, or phones would round it.
- One address is one account, whatever the case of its letters A to Z (`accounts.Key`).
- **Limits that protect an account are in the database** (`controllers/limits.go`): sign-in, current password, requests for a code, mail. In memory they would start again whenever a server that sleeps between visits wakes up, and two servers would each allow the whole of them. Whom a limit is about is stored only as a keyed hash.
- **A place is `middleware.Place`**, never `ClientIP()`: an IPv6 connection has at least 2^64 addresses, so they count as one. A limit that strangers elsewhere can use up does not hold where the account has signed in, renewed its session or used a code from the mail during the last 30 days (`knownPlace`). **What stays possible:** a stranger who asks without a pause can use up an account's mail, and its tries from new places, for an owner who is at a place they have never signed in from. Without the limit the same stranger could fill the mailbox.
- Refresh tokens that follow from one sign-in are one session. Signing out ends all of it, also a token that a refresh is handing out at that moment.
- Nothing is stored for an account that is gone, and an account being deleted is gone from the first moment. A side that cannot delete all at once finishes by itself what a failure left.
- Limits that protect the server are in memory and count for each server: requests from one place, sync visits, exports. Keeping these in the database would cost a write for each request they refuse.
- `DELETE /me/sessions` signs out every device, this one too.

## A server for phones only

`PHONES_ONLY=true` leaves accounts, sync and the export of what phones sent, and turns `PHONE_SYNC` on. Everything else is absent and `/info` says none of it. The handler is made with `controllers.NewPhones`, which has no SQLite stores, so a route added there must not use `h.s`; `routes/phones_test.go` holds the list of routes. It refuses `DEMO_MODE` and `REGISTRATION=first-user`, which is what Compose sets when nothing is said, so `REGISTRATION=open` or `closed` goes with it. Started on a database with workouts, it leaves them alone and warns that nobody can see them. The app without its own data cannot use such a server.

### What a day may cost

For a server that anybody can reach. Each is a number a day, counted in the database, half of it at once and the rest spread over the day; unset or `0` is no limit, so a server of one's own has none. `cloudrun/deploy.sh` sets them for the hosted one.

- `SIGNUP_DAILY_LIMIT` new accounts in all, and `SIGNUP_NETWORK_DAILY_LIMIT` from one network (`middleware.Network`). Counted in `mayRegister`, so Apple and Google count too. Beyond it `429 RATE_LIMITED`, and a `WARNING` in the log.
- `SYNC_READ_DAILY_LIMIT` parcels read for the phones of one account, wherever a phone says it stands. A visit with nothing to read is not counted; the last read of the day may go over.
- `EXPORT_DAILY_LIMIT` exports of one account.

A sign-up that ends without an account is given back to the day; the limits of the minute in front of the route keep the try.

A server also works on `syncAtOnce` visits at a time, one for an account, and takes 10,000 documents in one ([the guide](sync.md)), and one for phones makes two exports at once. Every answer says `Cache-Control: no-store` unless its handler says otherwise (`middleware.NoStore`).

### On Firestore

`backend/firestore` is a second side of `accounts.Store` and `phonesync.Store`, for a server that runs on Google. It is only in a program built with `TAGS=firestore sh build.sh`, because its client is larger than the rest of the server, and only used when `FIRESTORE_PROJECT` is set, which needs `PHONES_ONLY=true`. No published image has it.

- `cloudrun/` has what puts it on Google: the scripts, and [a runbook](../../cloudrun/RUNBOOK.md). Nothing about the project itself is in this repository.
- **It has not run on Google yet.** It compiles, and the contract tests know it: `FIRESTORE_EMULATOR_HOST=localhost:8085 go test -tags firestore ./accounts ./phonesync ./firestore`. Without the emulator they are skipped and say `NOT TESTED`.
- Its package comment says what lies where. `firestore/indexes.json` must be set on the database, or sessions and limits are never cleared away and every write costs index entries nobody reads.
- `Replace` and the deletion of an account take several steps. The comments there say what each step protects; do not change their order. A server finishes deletions that stopped halfway when it starts and then every hour.
- `TRUSTED_PROXIES` must be set, or it does not start: Google's front has an address outside the ranges that are trusted by default, and all people would count as one place.
- The commands of the program (`reset-password`, `export`, `delete-account`) work on SQLite only and refuse to run when `FIRESTORE_PROJECT` is set. `sync-restored` works on both, and on Firestore also deletes again who had left.

## Passwords at Firebase

`ACCOUNT_LOGIN` = `own` (default: everything above) | `firebase`. With `firebase`, Google's Firebase Authentication keeps the passwords, makes the code for a new one and checks Apple and Google sign-ins. Accounts, sessions, limits and the data stay ours. It is for a hosted service; a server of one's own needs nothing from Google. `/info` then says `"password_reset": "link"`: the mail holds a link to a page of this server, and no client is asked for a code.

**Signing in to an address that Google has locked.** After many wrong passwords Google refuses an address for a while (`TOO_MANY_ATTEMPTS_TRY_LATER`), also wrong ones that were tried past us. We answer that as a wrong password, after the same floor, and log a `WARNING` without the address: saying more would tell that the address has an account. So while the lock lasts the owner is told "wrong email or password" with the right password too. It ends by itself; Google's own message also says that a new password by mail lifts it at once (not tried here).

**Settings.** `FIREBASE_PROJECT`, optional `FIREBASE_PROVIDERS=apple,google`. No API key is needed: every call goes with the token of the service. `FIREBASE_API_KEY` (secret) is only for the case that Google refuses a call without one, and must then be a key that is in no mail and no app. It refuses to start with `GOOGLE_CLIENT_IDS`, `DEMO_MODE`, `REGISTRATION=first-user`, or `apple` without the four `APPLE_*` settings. The program must run on Google: it takes the token of its service from the platform, and that service needs `firebaseauth.users.create`, `get`, `update`, `delete` and `sendEmail` (`cloudrun/setup.sh firebase`). `FIREBASE_AUTH_EMULATOR_HOST` is for tests and is refused with `ENV=production`.

**The mail for a new password** is sent in one of two ways, and the server says at its start which.

- With `SMTP_HOST` (the settings above) and `PUBLIC_URL` (where people reach this server; `https` in production), Google only makes the code (`returnOobLink`) and the server mails its own link to `PUBLIC_URL/account/action`, in English or Spanish, under `MAIL_DAILY_LIMIT`. Only the code is taken from Google's link: never its address or key.
- Without, Google mails its own link, to the action URL of its template. Google refused to change that URL on a new project, so this way reaches our page only where the template already can be changed.

Turn the mail service's open and click tracking off: click tracking passes the code through its redirect.

**In the Firebase console**, or parts of this break without saying so: user account linking set to *Create multiple accounts for each identity provider* (else a Google sign-in takes over an unverified password account and deletes its password, which is joining by address); email enumeration protection on; and, without `SMTP_HOST`, the password reset template's action URL on `https://OUR-DOMAIN/account/action`.

**The key in Google's links** is public. It is restricted so that Identity Toolkit does not answer it, and sign-up by clients is off ([runbook](../../cloudrun/RUNBOOK.md#passwords-with-firebase)). Else a stranger guesses passwords past our limits and uses a mailed code without us.

**Changing the mode of a server with accounts is not supported.** Passwords do not move: an account made under one cannot sign in under the other.

**Rules** (`controllers/firebase.go`, `firebase_reset.go`; the client is `backend/firebaseauth`)

- A user of Google's is an identity of the account, `password`, `google` or `apple`, with Google's id as its subject. The account's hash is `accounts.NoPassword()`.
- Every rule of sign-up is held before Google is asked. With Apple or Google that is not possible, since only Google says who it is: a sign-in that ends without an account deletes the user it made (`dropUnused`).
- Our limits come before Google's: a refused try never reaches Google, which counts wrong passwords too and sees one address for everybody, ours.
- Google takes a token of Apple's once, also when we then refuse the sign-in. So ask for the tick before Apple opens; a token sent again costs the person a second sheet.
- Users are made as the owner of the project: with a key Google takes [100 new accounts an hour from one address](https://firebase.google.com/docs/auth/limits). That the limit does not hold for the owner is Google's staff [saying so](https://groups.google.com/g/firebase-talk/c/dEWu-EoqIqI/m/IZhfeVl_BAAJ), not its documentation.
- A new password ends every session before Google hears of it, and again after. A sign-in reads the account's version before it asks Google. So a session of an old password cannot outlive the change.
- A change of password that does not go as asked still ends the other sessions, which happened before Google was asked. The device that asked keeps one: its old refresh token, known by the id that the access token of the same pair carries, is taken once more until every session ends again (`keepDevice`). The answer says which it was: `PASSWORD_NOT_CHANGED` where Google surely did not do it (`firebaseauth.ErrNotDone`: it refused, or was never reached), `PASSWORD_CHANGE_UNSURE` where nobody knows (no answer, a 5xx), and then the sessions are ended a second time.
- An account without a password (Apple or Google only) gets a link too. Google has no code for it, and no user is made or joined for a request that anybody can send, so the link holds a code of this server's, kept and checked like the code of `ACCOUNT_LOGIN=own` (`sendOwnLink`). The used link is the proof of the address: only then is a user made at Google, after any that has the address and no account is removed, and joined (`firstByLink`). This needs `SMTP_HOST`; where Google mails its own link, such an account gets no mail.
- A password that was set at Google past this server ends the sessions, at their next renewal or at the next sign-in with it (`setElsewhere`). It counts as set elsewhere only when it is newer than the account's identity, so what the server sets itself, also for a stranger who asks for a mail, ends nothing. No answer ends nothing.
- A refused sign-in takes 2 seconds: an address with an account asks Google twice, one without once.
- Whoever asks for a reset mail has their IP address sent to Google, which asks for it with this. The mail service gets their email address and the mail.
- Whoever decides about a user of Google's holds the claim on it first (`claim`): it is a row of the limits, so it holds across servers. A second request meanwhile gets 503.
- A user without an account is nobody's: the next sign-up with its address removes it and makes a new one, never taking it over, since whoever made it may still be signed in to it; a sign-in with Apple or Google removes it too. One that any account holds, under any name, is never touched (`nobodys`).
- After an answer of Google's that was lost, the address is moved back, at once or at the next sign-in (`restoreAddress`). A reset makes a missing password user again.
- A deleted account is gone at once. Its users at Google are handed to `accounts.Outside` and kept until that works, at start and every hour.
- The reset mail is asked for and sent before the answer: a host may stop the processor after it. A request for one takes 4 seconds here (`linkTime`), and Google and the mail server share one deadline half a second short of that. A mail that was cut off before the mail server had all of it gives back its use of the account and of the day.
- The limits on reset mail are tighter than under *Password reset by mail*, because anybody may sign up (`mayMail`). A quarter of `MAIL_DAILY_LIMIT` is kept for places an account is known at, so that a few strangers cannot use up the day. Where known, an account gets 3 at once and 3 a day; elsewhere the 5 and 6 above. An account younger than 3 days gets 2 at once and 2 a day, and counts as known nowhere. One IPv4 address, or a whole IPv6 /48, has 5 at once and 6 a day sent, in the place of the limits per place and network above. A `WARNING` says once a day when a fifth or less of the shared part is left. The caller is never told that a limit was hit.
- The page of the link is never logged and nothing on it comes from elsewhere: its address holds the code. It takes the code out of the address at once and keeps it with the history entry, so that a reload works. Before anybody types it asks whose link it is (`/auth/password/reset/check`, the address partly hidden). Its script is tested in `apps/app/src/components/account/accountActionPage.test.ts`; its picture is a copy of the app's, which a test holds to it.
- Every call to Google has a time limit, and no log line holds a password, token, key, code or address.

**Tests** run against a stand-in in every `go test`, and against Google's Auth emulator in CI (`firebase` job). The emulator has no rate limits, checks no signatures and no enumeration timing.
