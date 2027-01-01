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
- Send at most about 800 KB in one visit; the request may be 900 KB, a document 128 KB, and a visit 10,000 documents.
- The server works on a few visits at a time. A `503` or `429` means later: send the same lot again.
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
- A set the plan gave no weight is not asked about: the first weight lifted on it is its target. The workout that lifted it owns it: correcting the workout corrects it, deleting it hands it to the next workout that has one, until somebody types over it or takes an increase. A weight taken away by hand (`weight_cleared`) is not filled in again, and no increase is suggested on it. The phone holds it as an offer marked `from` (`offers.ts`); a server writes it into the set and keeps who says it (`stores/first_weight.go`).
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
- The data on a phone belongs to one account. Signing in to another rejects with `OtherAccountError` and sends nothing; `{ adopt: true }` would put the data into the new one; the app never passes it, as the data may be somebody else's. `register` finds out before it asks the server, or the new account would stay behind.
- The pages are in `components/account/`, with routes under `(auth)/account/` (from Welcome, `auth/AccountEntry.tsx`) and `(tabs)/settings/account/` (signing in again, a new password). `accountOffered` (`lib/lyftr.ts`) guards both. `useEnter` is the one way a form signs in. It never shows or sends what another account left on the phone: that is erased first, and asked about when that account has not got all of it. From Welcome it goes in only once all of the account is here, and skips the questions when the account has a plan.
- Apple and Google: `lib/socialSignIn.ios.ts` asks the provider and answers with a proof, or null when the person left. Android and the web offer neither (`socialSignIn.ts`). The provider gets the SHA-256 of the nonce, our server the nonce. They stand under the email form, as in most apps (founder, 2026-12-27). A button shows only when the build can ask and `/info.social` names the provider, and only these pages have them, which speak to the hosted service alone: no other server may be given such a token.
- `useSocial` is the pages' side of it. The server takes a proof once but may refuse it first, so what it asks for (consent, an invite code, the account's password) goes with the same proof, and `phoneAccount.social` keeps the answer for a second go after `OtherAccountError` or when the data did not come. A kept proof the server refuses (used up by an answer that got lost, or run out) makes `useSocial` ask the provider again by itself. No account is made before the consent is given.
- A provider's sign-in stands in for the password at "Set a password" and at deleting the account (`useProof`, which asks `/info` and `/me/sign-in` at that moment and never guesses without an answer). With Apple linked, deleting always asks Apple, also of somebody with a password: the server needs the fresh code to tell Apple. The sheet closes before the provider's window opens.
- The buttons follow the providers' rules: Apple's is the system's own, Google's has its colours, logo and font (`SocialButtons.tsx`). The font file holds only the letters of the label; make it again when the label changes.
- What needs no session (`/info`, the reset code) is in `lib/hostedAccount.ts`. `resetCodeOf` forgives case, spaces and the dash. A code works once, so after a reset that succeeded only the sign-in is tried again.
- **A deleted account's data is never nobody's.** It goes on belonging to the account that is gone, so an app stopped before it was erased gives it to no one. It is erased as soon as the service confirms; that Apple still lists the app is said on Welcome afterwards (`AppleLeftSheet`).
- **A deletion without an answer is a question, not a fact.** `deleting` is written beside the person before the request, so an app stopped meanwhile still has it. A refusal takes it away (also one for an ended session, unless an earlier request is still unanswered), and so does the next visit the server answers. If the session ends with it, the account page says that the account may be gone and offers "Clear this phone"; nothing is erased by itself. Only `"deleted": true` counts as deleted.
- Signing out in the app clears the phone (`leavePhone`), so the next person finds nothing. `SignOutSheet` first says how many changes are nowhere else, and can wait for the backup and then sign out by itself. `phoneAccount.signOut` alone keeps the data and the marks; only the next sign-in to the same account sends them.
- A visit is made when the app is opened or comes back (not twice in half a minute with nothing to say), five seconds after an edit, when the app goes to the back with an edit not sent, and again and again with longer pauses while there is no signal and the app is in front. Never in a workout's way: nothing waits for one.
- What came makes the stores read again, and a page that is up too when it gives its read to `useOnReceived`.
- Settings has one line for all of it (`BackedUpLine.tsx`).
- `LYFTR_API=/path/to/lyftr-api npx jest src/phone/account` (in `packages/shared`) runs the account's tests against a built server, which it kills and puts back from a copy. Without the variable they run against a stand-in.

## Photos

A photo of an own exercise is two things: a document of the kind `photo` (`{exercise, photo_id}`), which syncs like any other, and a picture, which does not. `packages/shared/src/phone/photos.ts` is the only home of these rules; the files are `apps/app/src/phone/photoFiles.ts`.

- **Not a field of the exercise.** An older app writes an exercise anew when it is edited and would drop the field. It keeps a document of a kind it does not know.
- One document an exercise, its uid made from the exercise's, so of two phones the later edit stands. Removing a photo deletes the document. Replacing makes a new id: **the picture under an id never changes.**
- **The document goes up first, then the picture.** A phone that deletes pictures no document names would otherwise take one on its way from another phone. For the same reason it asks for the list first, makes a full visit, and only then deletes; and not at all when that visit had trouble, or while a photo or exercise changed here is unsent.
- **Photos have a run, a pause and a count of failures of their own** (`account.ts`, `photosNow`). One that cannot go keeps no workout from its account, and is no `problem` of the account.
- The pictures lie beside the database (`lyftr-photos/`), not in it: Android's own backup takes 25 MB at most. So a phone put back from that backup fetches them from the account.
- A picture comes down when a screen asks for it, the small one for a list, and stays. Lists never wait for it.
- After a new `epoch` a phone lists what the server has and sends again what it holds.
- Whether the service takes photos is asked for (`/info`, `phone_photos`) and kept. Without it the option is hidden, and what is there can still be seen and removed.
- A picture not sent yet counts as waiting, so signing out warns. One the service cannot read is not sent again until the person asks; one there was no room for also goes once a photo was removed. An upload that only half arrived is answered with `PHOTO_BUSY`, never `PHOTO_INVALID`.
- **The backup file names a photo and does not hold it.** The backup page says so, and so does signing out when a file is all that can be saved.
- Nobody has a photo whose phone was lost between the document and the picture. The screen then says that the photo is not on this phone yet.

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
