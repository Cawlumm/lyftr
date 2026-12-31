# Lyftr

Self-hosted workout tracker: Go (Gin) + SQLite backend, Expo/React Native app (iOS, Android and the web export), Docker. GitHub: https://github.com/Cawlumm/lyftr

This file holds what applies everywhere. Each topic guide in `docs/guides/` holds the full rules for one area: read the matching one before changing that area. The guides carry the same weight as this file, for people, agents and the automated PR review (`REVIEW.md`). Machine-specific setup goes in `~/.claude/CLAUDE.md` or the gitignored `CLAUDE.local.md`.

Most rules here were paid for by a bug. Where one names a file, that file is the only place the rule is enforced; a second copy is how it stops holding.

## Guides

| Before you touch | Read | The core rule |
|---|---|---|
| a date, day or time zone | [Time & Calendar Days](docs/guides/time.md) | A row records its own day; nothing re-derives it from whoever is reading. |
| a number or weight someone types or reads | [Numbers & Locale](docs/guides/numbers.md) | Store canonical, show the user's notation; `number.ts` converts both ways. |
| screen copy | [UI Strings](docs/guides/ui-strings.md) | Copy goes through `t()`, with matching keys in every locale. |
| the API client, saving or sign-out | [Failing Requests](docs/guides/failing-requests.md) | Every request settles, and only the server may end a session. |
| sync between phones | [Sync](docs/guides/sync.md) | The server keeps, the phones decide; a tidy never lowers a number. |
| how a set is entered, shown or counted | [Tracking types](docs/guides/tracking-types.md) | The exercise says what to ask for; the set says what it is. |
| a form page | [Form pages](docs/guides/form-pages.md) | Build it from `FormPage` and the shared field pieces. |
| onboarding, starter plans or first workouts | [Onboarding](docs/guides/onboarding.md) | No question blocks, and no retry makes a second plan. |
| a screen with an input near the bottom | [Keyboard](docs/guides/keyboard.md) | Give way through `KeyboardAvoid`; nothing else measures the keyboard. |
| a link into another tab | [Tabs and cross-tab links](docs/guides/tabs.md) | `router.navigate(href)`; `tabStacks.ts` decides the stack. |
| the server URL or the sign-in sheet | [Server choice](docs/guides/server-choice.md) | The hosted service is a name, never an address. |
| the demo account, sign-up or password reset by mail | [Demo mode and registration](docs/guides/demo-and-registration.md) | Demo data is seeded only when `DEMO_MODE` is on; no answer tells whether an address has an account. |
| web layout, motion, icons, links, headers | [Web](docs/guides/web.md) | One Expo web export; breakpoints, motion, icons and CSP each have one home. |
| builds, emulators or the dev stack | [Dev Setup](docs/guides/dev-setup.md) | Native builds go through EAS, never locally. |
| CI, e2e or a commit | [Test Requirements](docs/guides/testing-and-ci.md) | CI is the e2e gate; know what it does not cover. |

## Data that must not be broken

- Weight is stored in **lbs**, distance in **meters**, duration in **seconds**. Units are a display convention: convert with `lbsToDisplay` / `displayToLbs` (`packages/shared/src/utils/weight.ts`) and `metersToDisplay` / `displayToMeters` (`packages/shared/src/utils/distance.ts`) using `user_settings.distance_unit` (`km` / `mi`), and never store a display value. A missing distance unit follows the weight pairing (`kg` → `km`, `lbs` → `mi`).
- `exercise_id` foreign keys have **no ON DELETE CASCADE**: never delete from `exercises` while workouts or programs exist. A row the catalog stops listing is hidden (`upstream_missing_at`), never deleted; `markUpstreamMissing` is the one place that decides, and it refuses an export under half of what is held unless an operator confirms with `?confirm_removals=true`.
- The exercise catalog is open-exercise-db's **static snapshot** (`OEDB_CATALOG_URLS`), read from the local `exercises` table. Never add a live call to an oedb API.
- Migrations in `db/migrations.go` are append only; never change an existing one.

## Code

- Backend handlers answer with `utils.OK(c, data)` / `utils.BadRequest(c, msg)`. Routes: public under `/api/v1/auth/`, the rest under `/api/v1/` with a JWT; `admin/...` also needs `middleware.AdminOnly`.
- App API calls go through the shared client (`packages/shared/src/client.ts`, bound in `apps/app/src/lib/lyftr.ts`), never inline `axios` or `fetch`.
- Null-guard arrays from the API: `(w.exercises ?? []).forEach(...)`.
- A new page is a route file in `apps/app/app/`; it serves native and web. Phone first (about 90% of use), desktop second: check 390px width, both themes and the empty state.
- Every control's own box is at least 44x44.
- Reuse the shared piece before writing another. No new dependency without discussion. Comment only when the reason is not obvious.

## Run and check

```bash
cd backend && go run .                  # :3000 (`.`, not main.go)
cd apps/app && npx expo start --web     # :8081, point it at :3000
docker compose up -d                    # prod, needs .env with JWT_SECRET
```

Never build the native app locally (`expo run:*`, `expo prebuild`, `eas build --local`). Build the backend binary with `backend/build.sh`, never `go build` by hand. Go 1.26 is required.

Before a push:

```bash
cd backend && go test ./... -timeout 180s && go vet ./... && gofmt -l .   # CI runs neither vet nor gofmt
npm run lint -w @lyftr/mobile && npm run type-check -w @lyftr/mobile
npm run shared:test && npm run test -w @lyftr/mobile -- --ci --maxWorkers=4
```

(On a Windows checkout bare `gofmt -l` lists every file; the CI guide has the loop to use.) Then push and watch the run: done means CI is green, not that the push went through. Never push a change you have seen fail, and never skip or weaken a failing test.

## Git

- **Never force-push or rewrite published history**: no `--force`, `--force-with-lease`, rebase or amend of pushed commits. Fix forward with a new commit.
- Update a branch with `git merge origin/main`. Merge PRs with `gh pr merge --squash`.
- One feature or fix per PR, nothing half-finished on `main`. Priorities live in the issue tracker.
