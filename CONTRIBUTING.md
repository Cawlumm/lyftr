# Contributing to Lyftr

Bug reports, feature requests, and pull requests are welcome. Open an issue before submitting large changes.

---

## Pick Something Up

New here? Start with a [good first issue](https://github.com/Cawlumm/lyftr/labels/good%20first%20issue).
Each one says where in the code to look, what done means and how to test it, and needs no phone, no
Mac and no paid account. Issues marked [help wanted](https://github.com/Cawlumm/lyftr/labels/help%20wanted)
are open to anyone too, but take more knowledge of the code.

| Label | What it means |
|-------|---------------|
| `effort: small` | One or two files, with an example in the code to follow |
| `effort: medium` | Several files or one layer, with tests |
| `effort: large` | Several layers, or a decision to make first: talk to us before you write code |
| `in progress` | Someone is working on it. Ask on the issue before you start |
| `needs info` | Waiting for an answer from the person who opened it |

The effort says how much an issue touches, not how many hours it takes. The `size/` labels are
something else: they count the changed lines of a pull request.

**Claiming an issue.** Comment that you want it and how you would do it. We assign it to you. Open a
draft pull request within 14 days, even an unfinished one, or say that you need longer. After that
the issue is free again, and nobody minds. Please take one issue at a time, so there is something left
for others who are new.

**Stuck?** Ask on the issue or on [Discord](https://discord.gg/hfFWsrebQA). A question early saves
everyone a rewrite.

**What gets merged.** Changes that someone using or running Lyftr would notice, or that protect what they
logged. A test is worth adding when it fails once the code it covers is wrong. Please leave out renames,
reformatting and tidying the issue did not ask for.

**Using AI.** That is fine. The pull request asks how much it helped: run and test the change yourself,
and be ready to explain it in your own words. [`AGENTS.md`](AGENTS.md) is there for your tool to read.

---

## Local Development Setup

### Prerequisites

- [Go 1.26](https://go.dev/dl/) (with Go 1.27 two validation tests fail)
- [Node.js 22](https://nodejs.org/) (npm 10; with npm 11 the app type-check fails)

### Backend

```bash
cd backend
go run .
# API listens on http://localhost:3000
```

On first run the backend downloads the exercise catalog in the background (it needs network), so
the exercise picker can be empty for a moment. The demo account is
**not** seeded unless you ask for it — its password is published right below, so the
default is off everywhere, development included:

```bash
DEMO_MODE=true go run .
```

That same flag puts the one-tap "Try demo account" button on the login screen, so the
button only ever appears where the account exists.

**Demo credentials**
```
Email:    demo@lyftr.local
Password: password123
```

To seed additional food log history for the demo account:

```bash
python3 scripts/seed_food.py
```

### Frontend

```bash
npm install            # repo root: one install covers apps/app and packages/shared
cd apps/app
npx expo start --web
# App at http://localhost:8081, talking to the backend on :3000
```

On the sign-in screen, open **Server settings** and set `http://localhost:3000`.

The same app runs on a phone: `npx expo start`, open it in Expo Go and enter your computer's network
address as the server. Native builds go through EAS, never locally (see CLAUDE.md).

### Production

To run a server for real use, see [Install](https://lyftr-app.pages.dev/self-hosting/) and
[HTTPS](https://lyftr-app.pages.dev/https/).

### Screenshots and the film

The pictures in the README are made from a running demo, not by hand:
`scripts/capture-screenshots.mjs` and `scripts/capture-video.mjs`. How to set the demo up, and why
no catalogue picture may appear in them, is at the top of `scripts/capture-lib.mjs`.

---

## Branch Naming

| Prefix | Use for | Example |
|--------|---------|---------|
| `feature/` | New functionality | `feature/csv-import` |
| `bugfix/` | Non-urgent bug fixes | `bugfix/weight-unit-display` |
| `hotfix/` | Urgent production fixes — branch off `main` directly | `hotfix/auth-token-expiry` |
| `chore/` | Deps, tooling, CI, config — no behavior change | `chore/bump-go-1.27` |
| `docs/` | Documentation only | `docs/vps-setup-guide` |
| `release/` | Version bump + changelog prep | `release/v0.2.0` |

Lowercase, hyphen-separated, specific enough to be self-explanatory.

---

## Workflow

```bash
# Start from an up-to-date main
git checkout main && git pull
git checkout -b feature/your-feature

# Work, commit, push
git push -u origin feature/your-feature

# Open a PR against main
```

Bring the branch up to date with main by merging (never rebase a pushed branch) if it has been open a while:

```bash
git fetch origin
git merge origin/main
```

---

## Translations

You add or fix a language with a pull request.

UI strings live in one catalog per language in `packages/shared/src/i18n/locales`, shared
by every build of the app (web, iOS, Android). `en.json` is the source and the fallback. The languages the app ships
are listed in `locales/README.md`.

**Adding a language**
1. Copy `en.json` to `<code>.json` and translate the values; do the same for `phoneWords/en.json`.
2. Add it to `resources` and `LANGUAGE_NAMES` (its own name, untranslated) in
   `i18n/index.ts`; TypeScript flags a missing entry, and the picker's order follows
   automatically.
3. List it in `locales/README.md` (`catalog.test.ts` fails if the table and the registry
   disagree).
4. Add the code to both `supportedLocales` lists of the `expo-localization` plugin in
   `apps/app/app.json`, so the language appears in the iOS/Android per-app language settings.
   Mobile's `supportedLocales.test.ts` fails until you do; it reaches phones only with the
   next EAS build.
5. Run `npm run shared:test` and `npm run test -w @lyftr/mobile -- --ci --maxWorkers=4`. `catalog.test.ts` fails by key name on a missing or extra key,
   a changed `{{placeholder}}`, or a missing plural form.

**Key rules**
- Semantic dotted keys by screen, section, item and role (`settings.account.name.label`).
  Never the English sentence as the key.
- One key per context. Do not reuse a key because the English happens to match; the other
  language may not. Screens share a key only when the role and the English are both
  identical.
- One catalog file per language; the area is the top-level key (`settings`, `food`, ...).
- Never build a sentence by concatenation. Use `{{placeholders}}` and keep them verbatim in
  every language.
- Counts use plural keys (`key_one`, `key_other`, ...). Each language provides exactly the
  categories `Intl.PluralRules` gives it: Spanish needs `_one`, `_many` and `_other`.
- Numbers and dates never go through i18next. Format them with `utils/number.ts` /
  `dateUtils.ts` and pass the result in as a placeholder.
- Copy with inline markup or a link uses `<Trans>` with named components, not a sentence cut
  into pieces around a tag.
- Never translate at module load. A constant that calls `t()` is evaluated once, in English,
  and never follows a language switch. Store the key (or a `UiMessage`) and call `t()` where
  it renders.

**When lint flags a string.** The app's lint fails, as errors, on a literal in JSX text or
a string prop (`eslint-plugin-i18next`), and on copy handed to `apiErrorMessage`,
`useAsyncAction`, `useServerList`, a `set…Error` setter or a `label`/`placeholder`/`title`
default. Decide, in this order:
1. It is copy a person reads: add a key to `en.json` and `es.json` and render it with `t()`.
2. It is not copy (a style value, a field name, an enum token): add the prop, word or callee
   to `packages/shared/i18n-lint.cjs` with a comment saying why. Both apps read that file.
   Do not add an `eslint-disable` comment.
3. It cannot be fixed cleanly in this change: baseline that file with
   `npx eslint <file> --suppress-rule i18next/no-literal-string`, which writes
   `eslint-suppressions.json`. This is a last resort and the file only shrinks: when you
   migrate in an app that has one, run `npx eslint . --prune-suppressions` there and commit
   the smaller file.

**Renaming keys.** A key's identity is its translation memory (the lesson from Jellyfin).
Renaming a key for tidiness throws away every translation of it and forces retranslation.
Fix a typo by editing the English value in place; change the key only when the meaning
changes, because that is exactly when you want it retranslated.

---

## Commit Messages

Follow conventional commits:

```
feat(scope): short description
fix(scope): short description
chore(scope): short description
docs(scope): short description
```

Examples:
- `feat(weight): add CSV export`
- `fix(auth): handle expired refresh token`
- `chore(deps): bump Go to 1.27`

---

## Reporting Bugs

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md). Include logs. Don't skip steps to reproduce.

## Requesting Features

Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md). Explain the problem first, not just the solution.

---

## Code Standards

- **Backend:** `gofmt` before committing. Errors wrapped with context. No unnecessary abstractions.
- **Frontend:** Follow existing patterns. No new npm dependencies without discussion.
- **Tests:** Go controller tests, mobile jest tests, and Playwright E2E must pass before any PR.

```bash
# Backend
(cd backend && go test ./... -timeout 180s)

# Lint and types
(cd backend && go vet ./... && gofmt -l .)
npm run lint -w @lyftr/mobile && npm run type-check -w @lyftr/mobile

# Frontend unit tests (fast, no servers needed)
npm run shared:test
npm run test -w @lyftr/mobile -- --ci --maxWorkers=4

# Frontend E2E: drives the Expo web export served by the nginx compose stack on :8081
# (not `expo start`, which also uses 8081 -- stop it first). See docs/TESTING.md.
# .env needs JWT_SECRET and REGISTRATION=open
PORT=8081 docker compose -f docker-compose.yml -f apps/app/e2e/oedb-stub/compose.yml up -d --wait
(cd apps/app && npm run test:e2e)
```

**Unit (jest) vs E2E (Playwright):** unit-test pure logic, stores, hooks, and
isolated components — anything that runs without a real backend or cross-page
navigation; reserve E2E for full user journeys against the running stack. Unit
files are `*.test.ts(x)`; E2E specs are `apps/app/e2e/**/*.spec.ts`. Keep the two
suffixes/locations distinct so the runners never pick up each other's files.

For the full layer model (unit / integration / e2e), where a new test belongs, and
how to run each, see [docs/TESTING.md](docs/TESTING.md).

Never commit with failing tests. Fix root cause — don't skip or comment out.

---

## Pull Requests

- One feature or fix per PR — focused diffs only
- Reference the related issue if one exists
- PRs without passing tests will not be merged

## Contribution terms

You keep the copyright on what you write. By opening a pull request you confirm that you wrote it,
or have the right to submit it, and you agree that:

1. it is licensed under the project's licence: AGPL-3.0 or later, with the app-store permission in
   [NOTICE.md](NOTICE.md);
2. the project owner may also distribute it under other terms, for example in an app-store build or
   the hosted version of Lyftr.

The second point lets one person ship Lyftr where the AGPL alone does not fit. It takes nothing away
from the open-source version: what you contributed stays available under the AGPL.

## Questions?

Open a [discussion](../../discussions) or an issue.

## Not a coder?

Bug reports, doc fixes and telling other self-hosters it exists all help. If you'd rather
help with the running costs, see [Support Lyftr](https://lyftr-app.pages.dev/support/).
