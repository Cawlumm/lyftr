# Phone or server

**The rule: one place decides who answers, the server or the phone's own data, and everything else calls the client as before.**

Working on the phone with no server and no account is behind a build switch, `EXPO_PUBLIC_PHONE=1`, unset on every build. Unset, the phone's data is never opened. The web has none at all.

## Who decides

- **`packages/shared/src/backend.ts`** — `switchBackend` wraps the client; each method asks who answers when it is called. `Backend` is the client without `api` and `authAPI`, so a new server function fails the type check until the phone answers it. A phone method is `async` (a throw must reject, not escape), and refuses with `phoneError(status, code)`, using a server code.
- **`apps/app/src/lib/lyftr.ts`** is the only place that picks (`phoneBundle.guard.test.ts`). `probe` there answers `/info` for the phone without a request.
- A person on the phone has `useAuthStore().place === 'phone'` and `serverUrl === 'phone'` (`PHONE_OWNER`). Everything kept under an owner (outboxes, edit queues, copies, the workout in progress) therefore stays apart, and nothing kept for a server is sent while on the phone. `'phone'` is no web address: a place that shows or fetches an address asks `place` first.
- The stored server address is not touched. `ownServerUrl` reads the one to go back to.
- The phone and the demo never hold at once: entering one ends the other, and the server answers the demo. `homeUrl` keeps the address from before both.

## The start table (`createAuthStore.hydrate`)

| Found | Then |
|---|---|
| Session and an address (own, hosted or the demo's) | server; the phone's data is not opened |
| Session, no address | clear the session, go on |
| No session, the phone holds a person and says it is in use | phone |
| No session, a person that is not in use | signed out, `phoneData` |
| Nothing | signed out |

A sign-in that cannot be read (read twice) is `sessionUnread`, not "no session": nothing is cleared, the demo's mark included, and the next read decides. Meanwhile the phone is asked as if there were no session, so a person in use gets in and data not in use is still offered; a phone that cannot answer either gets Try again. Every `hydrate` the start waits for settles.

The mark "in use" lies with the phone's data, not in AsyncStorage: an iPhone backup leaves AsyncStorage out. Signing out on the phone only marks the data as not in use. Signing out of a server never touches it. A sign-in and the phone never both win: an account that lands while on the phone rests the data and leaves first, except that while a demo sign-in is on its way the phone is not entered at all, so the demo's token never meets another address. The phone's data gets `PHONE_WAIT_MS` to answer.

On a build that names a hosted service (`accountOffered`) nobody uses the phone without an account. The store then asks `holder` (`lib/lyftr.ts`) before it lets anyone in: the person has to have signed in once and all of the account has to have come. An ended session still counts, so nobody is locked out of their own workouts. Data without an account is only named on Welcome, and goes into the account its owner makes or signs in to. The rules below about using the phone without one are for a build with no hosted service.

## The screens

- A screen asks `phoneOffered` (`lib/lyftr.ts`, false with the switch unset) for what the phone way adds before anyone is signed in or to everybody, and `useOnPhone()` (`lib/onPhone.ts`) for what a person on the phone sees instead.
- An entry still in an outbox is "not saved yet" on the phone, never "uploading": `useQueuedWords` has the words.
- What can only show on the phone has an empty `.web.tsx` twin, to keep it out of that bundle (`phoneWeb.guard.test.ts`). Its strings are in `packages/shared/src/i18n/locales/phoneWords/`, one file per language, which `i18n/phoneWords.ts` merges into the catalogue on native; `phoneWords.web.ts` merges nothing. A key that a server or web screen also says stays in the main catalogue.
- "Connect my own server" (only where there is no hosted service; with one, sign out and choose it on Welcome) leaves the phone, keeping its data, once its question has closed, and Welcome opens "Welcome back"; only the person's own press goes to the sign-in.
- The phone's own errors carry `response.phone`, so that nothing speaks of a server (`apiErrorMessage`, `starterPlanFailure`).
- Saving, loading and deleting the data is `lib/backupFiles.ts`, null with the switch unset, and every row that would offer one is then absent. A sheet closes before what it confirmed runs, and before a file picker opens.
- A database that cannot be opened gets "Load a backup file" (not with a hosted service) and "Start again" on Welcome; both move the file first, unread, into a folder of its own under `lyftr-aside/`. Nothing overwrites or removes it but "delete everything". A database that opens, a newer one and a full disk are never moved.
- A sign-in's answer is dropped when the server's address changed while it was on its way (`stores/auth.ts`).

## Where the code goes

- Rules and the phone's backend: `packages/shared/src/phone/`, **not** exported from the package index (the web bundle has no room). The app imports them as `@lyftr/shared/src/phone/...`, only from `apps/app/src/phone/`. Every module of both folders starts with `import './marker'` (or `@lyftr/shared/src/phone/marker`); CI greps the web export for that string.
- Database and bundled list: `apps/app/src/phone/`; `index.web.ts` exports `null` and imports nothing.

## What the client fills in

The client adds the offset, the diary day and the default lengths to a call before it sends it. That is `packages/shared/src/utils/stamp.ts`, and it sits below the switch: the phone's backend is given the call as the screen made it, and passes it through the same helpers. A new stamp goes in that file, never into a method of the client.

## The phone's store

- The one added dependency is `expo-sqlite`, Expo's own SQLite: the phone keeps its data in one database file, with transactions, and a copy before an upgrade.
- Store code is written against `driver.ts` and tested on real SQLite in Node (`testing/nodeDriver.ts`); the app's side is `apps/app/src/phone/expoDriver.ts`. `Store` does one job at a time, and everything one `write` touches is kept together or not at all.
- The database's shape is `upgrades.ts`, append only, counted by `PRAGMA user_version`. A file that cannot be upgraded, or is newer than the app, is left as it is (`PhoneDataError`). `fixtures/v1.phonedb` is a version 1 file; never write it again.
- The exercise list, `apps/app/assets/exercises.json`, is edited by hand and finished by `apps/app/scripts/build-exercises.mjs`, which also writes the server's copy: no steps, no pictures. A number once given never changes.
- An area of the backend is a file (`workouts.ts`, `programs.ts`, `weight.ts`, `history.ts`, `food.ts`, `exercises.ts`, `settings.ts`). It reads, asks the rule files, and writes what they answer in one `write`.
- `documents.ts` is how a workout and a program lie in the database: they name an exercise by its lasting id and are read back with it as it is now, so renaming or archiving rewrites nothing. Answers have the server's shape, its left-out zeros included.
- Every workout is kept in memory (`workoutCache.ts`) until one is written. A write that does not go through the backend's context (loading a file) has to empty it.
- Every edit through `put`, `delete` or `bury` takes a later `edited_at` than what it replaces and is marked as unsent. Only `sync.ts` and `syncMerge.ts` write with `place`, `refit` or `mark`, which are no edits ([Sync between phones](sync.md)).
- What the app keeps beside the database for `PHONE_OWNER` (outboxes, copies, the workout in progress) has the same owner for the next person, so delete everything and a new database clear it (`forgetKept`).
- Ids that must not make a row again after a removal are kept beside the documents (`retired.ts`); a backup has to carry them or say that it does not.
- Food: `foodFetch.ts`, made once in `createPhone`, is the only way to the outside food database, so its limits hold. What it read is kept in the `kept` table (no documents, may be thrown away). The pages ask it on the search key or the button, never while typing, and look in the food already eaten before asking for a barcode.
- No target is given on the phone: 0 means none. The food pages read them through `components/food/useTargets.ts`.
- A call with no answer yet is in `NOT_ANSWERED` (`client.ts`) and refuses with 501, which an outbox keeps and tries again.

## The backup file

`phone/backupFile.ts` (pure) and `phone/backupLoad.ts` (the write).

- **One format:** the server's JSON export, `schema_version` 1, `made_by: "phone"`, so `POST /restore` takes it unchanged. A row is its document as it lies on the phone, exercise written as the export writes it, plus `uid`, `id`, `edited_at`. What a server has no place for (removed rows, deletion marks, retired client ids, kinds of a later version in `other_documents`) is in fields it passes over. `kept` stays out.
- `fixtures/backup-v1.json` is what the writer makes; Go restores it (`backend/stores/restore_phone_test.go`). Rewrite it with `WRITE_FIXTURE=1` only when the format is meant to change, and add fields, never rename them.
- **A new document kind** is carried as it is; give it a list in `FLAT` when the export has one, and a limit check.
- **Loading** adds what is missing and deletes nothing: of two of a thing the later edit holds, a row without `edited_at` (a server's) never beats one held, and what was deleted here stays deleted unless asked. Settings come from a file only when nothing is logged here. A kind with its own list is not read from `other_documents`. A row that breaks a limit of `limits.ts` is left out and counted before the person agrees; a foreign, newer or damaged file changes nothing.
- It holds no pictures. A `photo` document ([Photos](sync.md#photos)) is carried in `other_documents`, so loading the file on a phone with the account shows the photos again.
- A server takes a file up to 20 MB, which is about 5,000 workouts.
- `week_number` (the days planned from a Monday on) and `pause` (ill or away) are in `week_numbers` and `pauses`, absent in older files. `weeks.ts` says which can be counted with; one that cannot is left out of a file and passed over from another phone. A phone that holds only a `week_number` is still empty (`LOGGED`), so a file's settings are taken.
- `updateSettings` writes the `week_number` rows in the same transaction as a changed `days_per_week` (`weeks.ts`, `keepPlannedNumbers`; the cases are in `fixtures/weekNumbers.json`). Weeks in a row are shown on the phone only: a server keeps no number per week, so a change there would rewrite the past.
- `week_change` is a changed week of Pro (`weekChange.ts`, `pro/dated.ts`): one document a change, tied to its program by uid, with days, rows, sets and exercises named by uid. None is deleted: Undo writes `ended`, because what was trained under it is read by it and the free weeks are counted from them. The easier weeks after a break (`step`) carry no fixed dates; `dated` puts them in the calendar from the workouts done, so every phone reads the same week. `weeks.held()` lays their smaller number of days over the planned ones.
- On a server of one's own, where Change this week is there for everybody ([Pro](demo-and-registration.md#pro-the-routine-limit-and-the-shop)), the same documents are in its `kept_documents`, through `client.keptAPI` (`components/fit/store.ts`, `pro/weekDoc.ts` for both). A change is only ever new or ended, so two phones never choose between versions: both changes stay, and an end on either side is an end. In the app everything is named by number there too (`numbered`), since an older server gives no uids and a week changed then must be readable after its update.
- Once the easier weeks are done, a lift not done at its last easier weight stays at it, or at what was done since (`heldBack`). It is worked out from the workouts and not kept; when nothing is held, the way back is written as ended.
- A workout made of several days of a program sends `covered_day_ids` (its own day last). Every one of them counts as done in the round, here and on a server (`stores/covered_days.go`). An older server drops the field; the app then marks them itself for as long as the round lasts (`withCovered`).
- A suggested target nobody has answered lies in its workout (`offers`), so a phone gets it back and a server's restore passes it over.
- `plugins/withPhoneBackup.js` puts the database into Android's own backup. Only a real APK shows that it works.

## The file on the device

- `lib/backupFiles.ts` logs every failure with `[backup]`; the screen says a few words only.
- Android reads a picked file at its `content://` address, never the picker's cache copy, which Expo Go does not let the app open.
- Android's share sheet cannot keep a file on the phone, so Android also has "Save on this phone" (the folder picker).

## Rules that exist twice

A training rule the server has in Go and the phone in TypeScript **changes in the cases first**: `packages/shared/src/phone/cases/<rule>.json`, `{ rule, cases: [{ name, input, answer }] }`. Go runs it with `sharedcases.Run` (`backend/sharedcases`; `runSharedCases` in `backend/stores`), from a test named `TestSharedCases_<rule>` in `backend/stores`, `backend/controllers` or `backend/phonesync`, Jest with `runCases` (`cases/runner.ts`). Numbers may differ by 1e-9, no more. Inputs are made up, never from a real database. A case file only one side reads fails. Run the Go side with `go test ./stores ./controllers ./phonesync -run TestSharedCases -count=1`: the JSON lies outside the Go module, so a cached pass hides a changed answer.
