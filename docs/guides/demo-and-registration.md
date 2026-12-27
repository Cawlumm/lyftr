# Demo mode and registration

- Demo account: `demo@lyftr.local` / `password123`, with a four-day upper/lower program, 10 weeks of workouts, weigh-ins and food, built by `backend/seed` with dates counted from now. **Seeded only when `DEMO_MODE` is on, and it is off by default everywhere, development included** (`ENV` itself defaults to `"development"`, so keying off it seeded a published password). Opt in with `DEMO_MODE=true go run .`; Compose passes `${DEMO_MODE:-false}`, `fly.toml` sets it true.
- The public demo is rebuilt at every start and hour by `lyftr-api demo-reset --delete-every-account` (`fly/reset.sh`). It **deletes every account**, so it refuses without `DEMO_MODE` and the flag; nothing else may call `seed.ResetDemo`. No stored copy of the database exists.
- The demo's sample data must end today or yesterday for a visitor from Honolulu to Kiribati: its account lives in UTC-10 for workouts and weigh-ins, and food is filled to the latest today anywhere (the history endpoint stops at the account's today on a demo). `seed/demo_data_test.go` holds this.
- The same flag drives the demo button on the welcome and sign-in screens, exposed as `demo_mode` on `/api/v1/info` and read via `demoMode()` from `@lyftr/shared`. Never gate the button on `import.meta.env.DEV` — it is decided at build time.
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
- **The nonce is hashed.** The app gives the provider the SHA-256 of it and this server the nonce itself, so a token alone is of no use to whoever finds one. Both providers put into the token what they were given ([Apple](https://developer.apple.com/documentation/authenticationservices/asauthorizationopenidrequest/nonce), [Google](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation)). A token works once (`spend`), but a refusal does not use it up: it can be sent again with the consent, the invite code or the password.

**Rules**

- **Never join an account because the address is the same**, however well the provider has confirmed it. Sign-up does not prove that an address is somebody's, so the account may have been made by a stranger who waits for its owner. The answer is `409 SOCIAL_ACCOUNT_EXISTS`; giving the password joins the two, and who does not know it sets a new one by mail first, which puts a stranger out.
- **A new password takes away every identity whose address is not the account's** (`accounts.Identity.Confirms`), whether it was set in the app, by mail or by the operator. Otherwise a stranger who made the account and moved it to the owner's address, or who knew the password for a while and joined a Google account of their own, is still in after the owner has set a new one. In the app, the provider that vouched for the change stays. The price: somebody whose address is not the one at the provider, and who changes the password with the old one or by mail, signs in with it from then on. Their Apple or Google button makes a new account if the address is another one.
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

### On Firestore

`backend/firestore` is a second side of `accounts.Store` and `phonesync.Store`, for a server that runs on Google. It is only in a program built with `TAGS=firestore sh build.sh`, because its client is larger than the rest of the server, and only used when `FIRESTORE_PROJECT` is set, which needs `PHONES_ONLY=true`. No published image has it.

- `cloudrun/` has what puts it on Google: the scripts, and [a runbook](../../cloudrun/RUNBOOK.md). Nothing about the project itself is in this repository.
- **It has not run on Google yet.** It compiles, and the contract tests know it: `FIRESTORE_EMULATOR_HOST=localhost:8085 go test -tags firestore ./accounts ./phonesync ./firestore`. Without the emulator they are skipped and say `NOT TESTED`.
- Its package comment says what lies where. `firestore/indexes.json` must be set on the database, or sessions and limits are never cleared away and every write costs index entries nobody reads.
- `Replace` and the deletion of an account take several steps. The comments there say what each step protects; do not change their order. A server finishes deletions that stopped halfway when it starts and then every hour.
- `TRUSTED_PROXIES` must be set, or it does not start: Google's front has an address outside the ranges that are trusted by default, and all people would count as one place.
- The commands of the program (`reset-password`, `export`, `delete-account`) work on SQLite only and refuse to run when `FIRESTORE_PROJECT` is set. `sync-restored` works on both, and on Firestore also deletes again who had left.
