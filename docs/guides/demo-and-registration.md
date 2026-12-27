# Demo mode and registration

- Demo account: `demo@lyftr.local` / `password123`, with a four-day upper/lower program, 10 weeks of workouts, weigh-ins and food, built by `backend/seed` with dates counted from now. **Seeded only when `DEMO_MODE` is on, and it is off by default everywhere, development included** (`ENV` itself defaults to `"development"`, so keying off it seeded a published password). Opt in with `DEMO_MODE=true go run .`; Compose passes `${DEMO_MODE:-false}`, `fly.toml` sets it true.
- The public demo is rebuilt at every start and hour by `lyftr-api demo-reset --delete-every-account` (`fly/reset.sh`). It **deletes every account**, so it refuses without `DEMO_MODE` and the flag; nothing else may call `seed.ResetDemo`. No stored copy of the database exists.
- The demo's sample data must end today or yesterday for a visitor from Honolulu to Kiribati: its account lives in UTC-10 for workouts and weigh-ins, and food is filled to the latest today anywhere (the history endpoint stops at the account's today on a demo). `seed/demo_data_test.go` holds this.
- The phone app always offers the demo button and brings its own server (`lib/demo.ts`): it probes the public demo, moves to it and signs in ([Server choice](server-choice.md)). On web, the same flag drives the demo button on the welcome and sign-in screens, exposed as `demo_mode` on `/api/v1/info` and read via `demoMode()` from `@lyftr/shared`. Never gate the button on `import.meta.env.DEV` — it is decided at build time.
- CI's e2e runs against the production default with **no** demo account; the suite registers its own throwaway user in `globalSetup`.
- `REGISTRATION` = `open` (default) | `first-user` | `closed`, enforced in `controllers/auth.go` before any hashing and advertised as `registration_open` on `/api/v1/info`. `first-user` re-counts inside the insert transaction (`stores.UserStore.CreateFirst`) — the handler's pre-check alone loses the race. An invalid value is a startup failure, never a fallback to open.

## Password reset by mail

`POST /auth/password/forgot` (`email`) and `POST /auth/password/reset` (`email`, `code`, `new_password`), in `controllers/password_reset.go`. Both routes and `"password_reset": true` on `/info` exist only when `SMTP_HOST` is set; half a mail configuration is a startup failure.

- **No answer tells whether an address has an account**, in words, status or time. The request only puts the address in a line; the lookup, the code and the mail happen in `RunMail` after everybody has had the same answer. Every refused code answers `400 RESET_CODE_INVALID` after `resetFloor`, for whatever reason: wrong, run out, tried too often, locked, or no account. A new reason gets the same answer.
- A code is six digits, works for 15 minutes, once, and takes 5 tries. Wrong tries are counted per account over all its codes: 10 in an hour, then none works for an hour, which the person learns by mail and nobody else does (`stores/password_reset.go`; it survives a restart).
- Only a keyed hash is stored. The hash holds the address and the password it was made for, so changing either voids the code without anybody having to delete it.
- Requests: at most 3 an hour for an address, 10 at once and 20 an hour from one place. Mail: at most 5 a day for an account and `MAIL_DAILY_LIMIT` (200) for the whole server. A dropped request is logged and still answered like the others. These live in the process and start again with it.
- A reset ends every session and signs nobody in. The demo account gets no mail.
- Logs name the user id, never the address or the code.
