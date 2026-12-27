# Sync between phones

**The rule: the server keeps, the phones decide.**

The app's data lives on the phone. With an account, `POST /api/v1/sync` lets the phones of that account hold the same. Each visit sends what changed on this phone and gets what is new for it, in one request. The server stores each visit's documents as one squeezed parcel under the account's next number. It never merges and never reads a document beyond `uid` and `edited_at`.

Off unless `PHONE_SYNC=true`. While it is off the route is absent and `/info` says nothing; while it is on, `/info` has `"phone_sync": true`.

## One visit

`{"epoch", "after", "push", "docs"}`. `epoch` and `after` are the `epoch` and `seq` of the last answer, `""` and `0` before the first. `docs` are the changed documents, `push` an id for this lot. The answer is `204` when nothing is new, or `{"epoch", "seq", "more", "parcels": [[document, …], …]}`. `more` means visit again at once.

A document is a JSON object with `uid` (up to 64 characters), `edited_at` in the one form `2026-01-02T03:04:05.678Z`, `deleted_at` (null or a moment) and whatever else the phone keeps.

## What a phone must hold to

The app does it in three files of `packages/shared/src/phone/`, each the only home of its rule: `syncText.ts` (how a document is written), `syncMerge.ts` (which of two stands), `sync.ts` (one visit). `cases/syncMerge.json` and `cases/syncPhones.json` are run by Jest against those and by `phonesync/shared_cases_test.go` against the real server; a changed rule changes there first. `phonesync/phones_test.go` has a phone in a hundred lines.

- **The later `edited_at` stands. A deletion is an edit.** In the same moment the larger text of the whole document stands, compared by 16-bit units, so every phone picks alike.
- **A document has one text.** Keys in order, no spaces, and none of the numbers a phone gives its rows (`id`, `program_id`, `program_day_id`; `removed_with` names uids) nor what follows from them (`program_day_dropped` beside a `program_day_uid`). Written out again after a phone has kept it, it is the same text; `sync.test.ts` holds that for every kind. A number that only means something on one phone never goes into a document without being taken out in `unnumbered` and given back in `numbered`.
- **What may exist once** (a weigh-in a day, a planned number a Monday, the settings, a tracking choice, a favourite, an own food): the one that gives way becomes a deletion one millisecond after its own last edit, so every phone writes the same mark. Two exercises of one name both stay, as workouts name them by uid.
- A phone that joins an account takes the account's settings over the ones chosen on it, whatever the time. Two that the account itself sent are judged as everywhere.
- The time zone in the settings is this phone's alone: it does not travel, and noting it is no edit.
- An exercise this phone does not know gets a number made from its uid (`exercises.ts`, `strangers`), so that a program edited on an older app goes on naming it.
- Client ids that a received edit or deletion takes away are retired on this phone, so that a save tried again does not bring the row back.
- A new edit takes a moment later than the one it replaces, also when the clock went back.
- What was sent stays marked as unsent until an answer comes. Without an answer, send the same lot with the same `push` again (`push` is made from the lot's text, so a changed lot has another). A document edited meanwhile stays marked.
- Store `epoch` and `seq` in the same transaction as the documents they came with.
- **A new `epoch` means the server was put back from a backup:** mark every document unsent and visit again.
- An unknown kind of document is kept and never dropped; another phone may have a newer app.
- Send at most about 800 KB in one visit; the request may be 900 KB, a document 128 KB.
- A refusal of one document names its `uid` in `params` and stores nothing of that visit. Set that document aside, say so, and send the rest.
- `402 SUBSCRIPTION_REQUIRED` and `413 SYNC_ACCOUNT_FULL` leave everything on the phone. Visit without `docs` to go on receiving, and do not send again for six hours unless the person asks: a refused lot is paid for too.

## A write nobody made never beats one somebody did

The later moment stands, so **only what the person did may take a new one.** What follows from something else (a link let go, a suggested target, a value kept up to date) is written in one of these ways, never with `put`:

| What follows | How | Where |
|---|---|---|
| This phone's numbers for a workout's program and day, and that its day is gone | `refit`: no edit. A workout names both by uid, and `relink` works the rest out from the programs here | `syncText.ts` |
| Suggested targets | Not in the program. The workout that beat a target holds its `offers`, and a program is read with them. Only the answer (accept, dismiss, another target) is an edit of the program | `offers.ts` |
| The own food of an entry logged again, settings nobody chose (the time zone, "has been here" after a backup file) | `derive`: one millisecond after what it replaces, or 1970 | `food.ts`, `settings.ts`, `backupLoad.ts` |
| The one of two that gives way | One millisecond after its own last edit | `syncMerge.ts` |
| A backup file's rows and deletions | The moment the file gives them | `backupLoad.ts` |

- `put` with what is already there is no edit. A whole save (`programAPI.update`, `workoutAPI.update`) makes its rows anew and always is one; the screens save part by part.
- An edit writes the one document it is about. Moving a weigh-in onto a day that has one also deletes that one: the person did both.
- A suggestion goes with its workout: delete the workout and it is no longer made. So a workout keeps every target it beat, also where a better suggestion waits.
- An answer is kept with the set as the best offer it was about and the moment of the last (`answered`). A better offer from a phone not heard yet still shows, whatever either clock says, and so does the same lift done again later. An offer that beats the target waits, also when the target was another one when it was earned.
- The answer is part of the program. Another phone that edits the program later, without having heard of it, makes the suggestion come back: the later document stands whole.
- `linked` decides on this phone what `changeProgram` and `unlinkDeletedProgram` decide in the shared cases. One difference: a day turned into a rest day keeps its workouts here, and shows them if it becomes a training day again.
- `edits.test.ts` makes every call that writes and says which documents it may edit; a new call fails it until it is in a list. The random run in `sync.test.ts` holds the same after every step. Run it with `SOAK=200` after a change here.

## The account in the app

`packages/shared/src/phone/account.ts`, bound in `apps/app/src/lib/phoneAccount.ts`. `phoneAccount` is null with the phone switch off and on a build that names no hosted service, and whatever offers it is absent then.

- **The phone goes on answering every screen.** The account has a client and tokens of its own under `phone_…` keys, so its session is never a server person's (`useAuthStore`). Who is signed in lies with the data, so a phone put back from its own backup asks that person to sign in again.
- **Every sign-in and sign-out begins a new turn.** What an earlier turn's request brings writes no document, token or state, and nobody waits for it.
- `signIn` and `register` make the phone's person if there is none and get what the account holds before they answer; `enterPhone()` comes after. `true` means all of it is here, so the settings say whether onboarding is still to come. `false` means there was no answer: the rest comes by itself, and settings that arrive later still win over answers given meanwhile.
- The data on a phone belongs to one account. Signing in to another rejects with `OtherAccountError` and sends nothing; `{ adopt: true }` is for after the person was asked. `register` finds out before it asks the server, or the new account would stay behind.
- Signing out keeps the data and the marks. Only the next sign-in to the same account sends them.
- A visit is made when the app is opened or comes back (not twice in half a minute with nothing to say), five seconds after an edit, when the app goes to the back with an edit not sent, and again and again with longer pauses while there is no signal and the app is in front. Never in a workout's way: nothing waits for one.
- What came makes the stores read again, and a page that is up too when it gives its read to `useOnReceived`.
- Settings has one line for all of it (`BackedUpLine.tsx`).
- `LYFTR_API=/path/to/lyftr-api npx jest src/phone/account` (in `packages/shared`) runs the account's tests against a built server, which it kills and puts back from a copy. Without the variable they run against a stand-in.

## What the server must hold to

- **`phonesync.Store` is all that may depend on a database.** `contract_test.go` says what each side must do and runs against all of them. A new side is added to `eachStore` first.
- **A tidy never gives a document a lower number than it had.** A phone reads on from the number it has seen; a document moved below that would never reach it. The answer to a push leaves out that push's own parcel, so it looks once more whether a tidy has moved something into it (`answer`).
- A tidy keeps both of two versions made in the same moment. Which one stands is the phones' rule and is not repeated on the server.
- Documents are stored as the text they came as. Encoding them again would change what phones compare.
- `words.txt` is part of the stored format. Never edit it; a new list gets a new number.
- Limits are on the text and the number of documents as well as on what is stored (`MaxText`, `MaxDocs`, `pageText`): a megabyte of one letter squeezes to a kilobyte. An account makes one export at a time.
- An edit more than 48 hours ahead is refused, or it would win until that day comes.
- The demo account does not sync: strangers share it.
- Deleting the account deletes its log (foreign keys). The JSON export has the last version of every document as `phone_documents`, the marks of deleted ones too.

## After putting a database back from a backup

Run `./lyftr-api sync-restored` once. It gives every log a new epoch, and the phones bring back what the backup misses. The server notices by itself only when a phone knows a later number than it does; once another phone has pushed past that number nobody can tell, so do not rely on it.

What no phone holds any more is not brought back.
