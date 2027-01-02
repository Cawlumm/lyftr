# API changes

Breaking changes to the HTTP API, recorded when they land so the next release's notes
can carry them. Self-hosters and anyone driving the API directly are the audience — the
first-party clients are updated in the same PR and never notice.

Newest first. Delete an entry once it has shipped in a release whose notes mention it.

**Recording an entry is part of the PR that breaks something, not part of cutting the
release.** Everything between `v0.1.0-beta.6` and the entries below was reconstructed by
auditing the diff at tag time, which found nine breaks where this file held none — and the
one entry it did hold had already shipped, unannounced, a release earlier. A diff audit
catches what the author knew and forgot; it cannot catch what the author never noticed.
If your PR changes a status code, narrows an accepted value, or renames a response field,
add the entry in that PR.

## Photos for phones with an account (additive, off by default)

With `PHONE_SYNC=true` and `PHONE_PHOTOS=true`, `GET /info` has `"phone_photos": true` and `PUT /phone-photos/:id` (multipart, field `photo`, up to 2 MB) keeps a photo under an id the phone made: 32 hexadecimal digits. `GET /phone-photos` lists the ids, `GET /phone-photos/:id?size=thumb|full` answers the JPEG, `DELETE /phone-photos/:id` removes it. Those three also answer while `PHONE_PHOTOS` is off. `GET /export` has `phone_photos`. `/exercises/:id/photo` is unchanged.

## Whether the shop is closed, and the account in the export (additive)

`GET /info` of a server with `PHONES_ONLY=true` has `shop_closed`, true unless `SHOP=true`; other servers do not have the field. `GET /me/grant` answers `{"shop_id"?, "free_limits"?}`, what comes with a session, without a new one; empty where there is no shop. `GET /export` has `account`: `{"email", "created_at", "consent_at"?}`.

## The free limits and a shop id with a session (additive, off by default)

On a hosted service with `SHOP=true`, the answers of `/auth/register`, `/auth/login`, `/auth/social`, `/auth/refresh`, `PUT /me/password` and `PUT /me/email` also have `shop_id`, and `free_limits`, what is free without Pro: `{"programs"?, "exercises"?, "scans_a_day"?, "chart_months"?, "suggestions"?, "changed_weeks"?, "muscle_map"?: "week"|"month"}`. An absent one is no limit; `programs` and `exercises` are only there for accounts made at or after `ROUTINE_LIMIT_FROM`. A program may have `starter: true`, in answers and in the export. `GET /export` has `shop_id` too, for an account that has one. Older apps ignore all three.

## Settings: hidden weight (additive)

`GET` and `PUT /settings` gain `weight_hidden`: `true` takes weight off every screen, `false` (the default) shows it. An account that never set it reads `false`; an older server ignores the field and keeps showing weight. As with every setting, a field not sent is left alone. Hiding weight deletes nothing; the weigh-ins stay. The JSON export's `settings` gains `weight_hidden`, and a restore takes it.

## Exports and syncs one at a time, and daily limits

`GET /export` and `POST /sync` take one request per account at a time, and a server only a few exports at once. Another one gets `429 RATE_LIMITED` with `Retry-After`; a `POST /sync` that waits too long for a busy server gets `503 DATABASE_BUSY` with `Retry-After`. Send the same request again after that time.

Off unless set: `SIGNUP_DAILY_LIMIT`, `SIGNUP_NETWORK_DAILY_LIMIT`, `SYNC_READ_DAILY_LIMIT` and `EXPORT_DAILY_LIMIT`. Once the day's share is used, sign-up, sync or export answers the same `429`.

## Workouts: a short form of the list (additive)

`GET /workouts?short=N` answers up to N workouts (1,000 at most; `offset` and `q` as before, `limit` is not read) with only what training is counted from: `{"workouts": [{"id", "name", "started_at", "tz_offset_minutes"?, "exercises"?: [{"exercise_id", "sets"?: [{"reps"?, "weight"?, "is_warmup"?}]}]}], "exercises": [{"id", "name", "catalog_name"?, "muscle_group", "equipment", "is_custom", "tracking_type"}]}`, each exercise once. A number left out is 0, and `is_warmup` left out is false. Without `short`, or with one that is not a number from 1, the list is as it was. An older server ignores `short` and answers `limit` whole workouts, so send both and look at the shape of the answer.

## Signing in with Apple or Google (additive, off by default)

With `GOOGLE_CLIENT_IDS` or `APPLE_CLIENT_IDS` set: `POST /auth/social` `{"provider": "apple"|"google", "id_token", "nonce", "consent"?, "invite_code"?, "password"?}` answers like a sign-in plus `"created"`. The provider gets the SHA-256 of `nonce` in small hex, this route the nonce itself (32 to 200 characters). `409 SOCIAL_ACCOUNT_EXISTS` with `params.methods` means the address has an account; send the same request with its `password` to join them. Where `methods` has no `"password"`, one must be set by mail first, or the person signs in with the provider it names; if that is the one they just used, only the mail helps. Also `401 SOCIAL_SIGN_IN_INVALID`, `422 SOCIAL_EMAIL_MISSING`, `503 SOCIAL_PROVIDER_UNREACHABLE`, `404 SOCIAL_NOT_OFFERED`, and the refusals of `/auth/register`.

`PUT /me/password`, `PUT /me/email` and `DELETE /me` take `"social": {"provider", "id_token", "nonce", "authorization_code"?}` in the place of `current_password`: a sign-in of the last 10 minutes, once. `403 SOCIAL_OTHER_ACCOUNT` if it is somebody else's. A new password takes away every linked sign-in with another address than the account's, except the one used for the change. `DELETE /me` answers `"apple_revoked"` for an account that had Apple. New for everybody: `GET /me/sign-in` answers `{"password": bool, "social": [{"provider", "email", "added_at"}]}`, `GET /info` has `"social": []`, and the JSON export has `linked_sign_ins`.

## Sign out everywhere, and a server for phones only (additive)

`DELETE /me/sessions` ends every session of the caller, the one that asks too, and answers `200 {"signed_out": true}`. With `PHONES_ONLY=true` the server has only accounts, sync and the export of what phones sent; everything else answers `404`. The user in the answer to `PUT /me/email` now has the right `is_admin`. Limits on signing in no longer start again with the server. All addresses of one IPv6 connection (a /64) count as one. `POST /auth/logout` ends every refresh token of that sign-in, not only the one sent.

## Password reset by mail (additive, off without a mail server)

With `SMTP_HOST` set: `POST /auth/password/forgot` `{"email"}` answers `200 {"requested": true}` for every address, and `POST /auth/password/reset` `{"email", "code", "new_password"}` answers `200 {"reset": true}` or `400 RESET_CODE_INVALID`. Both answer `429` with `Retry-After` when asked too often. The code is ten letters and digits, written `ABCDE-12345`; small letters, spaces and a missing dash are fine. A reset ends every session. `GET /info`: `"password_reset": true`.

## Sync between phones (additive, off by default)

With `PHONE_SYNC=true`: `POST /api/v1/sync` (docs/guides/sync.md has the request, the answer and the rules), `"phone_sync": true` in `GET /info`, and `./lyftr-api sync-restored` to run after restoring a backup. The JSON export gains `phone_documents`, empty where nothing was synced.

## Photo upload: a lower pixel limit and a busy answer

`PUT /exercises/:id/photo` refuses a photo over 26 megapixels (was 40) with `413 PHOTO_TOO_LARGE`. The app resizes
to 1600 px before sending, so only other clients can reach the limit. A progressive or CMYK JPEG or a 16-bit PNG,
which take far more memory to decode, is refused over 13 megapixels, and a progressive CMYK JPEG over 6.5. One photo is decoded at a time; an upload
that waits 10 seconds for its turn gets `503 PHOTO_BUSY` with `Retry-After` and can be sent again.

## Food search and barcode answer calories for kilojoule-only products (fix)

`GET /food/search` and `GET /food/barcode/:code`: a product that gives its energy only in kilojoules now answers `calories` (kJ / 4.184, one decimal) where it answered `0`, and a figure the database holds as text no longer fails the whole answer with `INTERNAL_ERROR`. Shapes are unchanged.

## Restore an account from its export; lasting ids everywhere (additive)

`POST /api/v1/restore` takes a JSON export (`GET /export`, `schema_version` 1) as its body, up to 20 MB, and adds to the caller's account what it does not hold. Nothing is overwritten or removed, it is one transaction, and no suggestion or record is made. Rows are matched by id, else by name and time when they also say the same, else by the id an export from before ids would give them (worked out from the row's number and creation time, so it counts only if the rows also agree: a workout's start time and its name or content, a food's time, a program's name or content, a weigh-in's day, a favourite's or own food's name and brand). A row matched this way or by content is remembered, so deleting it here keeps it deleted. What was deleted on this server stays deleted unless the request says `?bring_back_deleted=true`, which adds it and forgets the deletion. It answers `{"counts": {"workouts": {"added", "unchanged", "deleted", "refused", "zeroed"}, ...}, "refusals": [{"kind", "uid"?, "name"?, "reason"}], "created_exercises", "settings"}`, with a count for each of `custom_exercises`, `tracking_overrides`, `programs`, `workouts`, `weight_logs`, `food_logs`, `saved_foods` and `own_foods`. `zeroed` is how many of the added rows held a negative number, which is stored as 0 (a weigh-in of 0 or less is still refused). `reason` is `invalid`, `too_large`, `unknown_exercise`, `day_taken` (the account's weigh-in for that day stays), `name_taken`, `custom_exercise_limit` or `duplicate_id` (the row carries the id of another row of the file that says something else; error code `RESTORE_DUPLICATE_ID` holds the words for it); the first 1000 refusals are named. `settings` is `applied` (the account held no data), `kept` or `absent`. A body that is not an export is `400 RESTORE_NOT_EXPORT` (or `BODY_NOT_JSON`), over 20 MB or too many rows `413 RESTORE_TOO_LARGE`, a file naming catalogue exercises (by id, or by a name its own exercise list does not hold) before the server has loaded its catalogue `503 RESTORE_CATALOG_NOT_READY`, a second restore on the server while one runs `429`, the demo account `403`. The file has one minute to arrive. A reverse proxy of your own has to allow a 21 MB body on this path. `GET /info`: `"account_restore": true`.

### Known limits

- `POST /workouts` accepts negative numbers; a restore stores them as 0.
- Deletions made before the upgrade left no mark unless the row had a `client_id`, so an older file brings those rows back.
- A server that has not loaded a catalogue accepts no file that names catalogue exercises.
- One restore runs at a time and may take 60 s to arrive, with no per-account limit. The database has one connection, so a very large file (100,000 food rows) holds it for over 10 s. A hosted service needs a per-account limit first.
- Saving a whole workout (`PUT`) replaces its exercises and sets, so their `uid`s change; the workout's stays. Anything that syncs must expect that.
- The id an older file would give a row is kept where the file was restored, not exported. An export of that server, restored into a third one, does not carry it there. An older file restored into the third one then finds only rows unchanged in name, time and content: an edited row is added a second time, and one deleted on the second server comes back.
- A row can be added twice when an older file this server has not restored before meets a row changed too much to agree: a workout whose start time changed, or both its name and content; a program renamed and changed; a food moved to another time; a weigh-in moved to another day; a favourite or own food renamed.
- A custom exercise refused as `duplicate_id` is not made: workouts and programs naming its id go to the first exercise with that id.
- A row can go missing when two accounts are restored into one, an older file is among them, and two different rows have the same row number, creation second and start time (and name or content; for foods the logged time alone). The second is counted `unchanged`.
- What was deleted is recognised in an older file by the row number, creation second and start or logged time (a program: number and creation second only). Another account's row that shares them is counted `deleted` (`?bring_back_deleted=true` adds it), and a row retimed and then deleted comes back from a file this server has not restored before.

The JSON export gains `made_by`, a `uid` on every workout, program, weigh-in, food and their parts, `program_uid`, `program_day_uid` and `program_day_dropped` on workouts, and `merged_into` on a custom exercise merged into a catalogue one. Its `schema_version` stays 1. Every exercise the API sends gains `uid`: the catalogue's id, or a custom exercise's `custom_uuid`.

## Exercises: the English name beside a translated one (additive)

Where an exercise's `name` is sent in another language, `catalog_name` holds the English one: on exercises, also inside workouts and programs, in `GET /stats/bests` and in the year review's records, the last two with `is_custom` as well. It is left out when `name` is the English name.

## Exercise list: your own history first, and a body part (additive)

`GET /exercises?yours=true` lists only what the caller has logged or made (non-archived), the last logged first; a search orders as usual. `muscle_group` may be a comma-separated list and matches any of them. `GET /info`: `"exercise_yours": true` for both.

## Best sets, workout summaries and program rounds (additive)

`GET /api/v1/stats/bests?date=YYYY-MM-DD` (the reader's today; without it the account's zone decides) answers `{"user_id", "date", "exercises"}`, one for every exercise with a working set that has reps: `{"exercise_id", "name", "equipment", "bodyweight", "best_set", "heaviest", "now"?, "ago_4"?, "ago_12"?, "ago_52"?, "sets_4", "sets_12", "sets_52"}`, each set `{"weight", "reps", "day"}` as lifted. Best is the exercise page's Best set; weights and estimates within 0.005 are the same. `now` is of the 28 days up to `date`; `ago_N` of the 28 days around the day N weeks before (14 before it to 13 after); `sets_N` counts the last N weeks. `GET /info`: `"best_sets": true`.

`GET /api/v1/workouts/summaries?from&to&q&before&before_id&limit&offset` (days inclusive, both optional, by each workout's own day; a bad one is `400 INVALID_FROM_DATE` or `INVALID_TO_DATE`; limit 50; above 400 is 400) lists, newest first, `{"id", "name", "day", "duration", "program_id"?, "program_day_id"?, "exercises": [{"exercise_id", "sets"}], "volume_lbs", "cardio_seconds"?, "cardio_meters"?, "bests": [{"exercise_id", "name", "set_id", "weight", "reps"}]}`. `q` matches the name as `GET /workouts` does. For the next page send `before_id` and `before`, the last workout's id and day (`before` stands in if that workout is deleted; alone it means earlier days). `cardio_seconds` and `cardio_meters` are the time and distance of distance work (a `distance_time` exercise, or any set with a distance); a timed hold is not in them, only in `exercises`. `GET /api/v1/workouts/:id/summary` is one of them, and is what to ask after finishing a workout, not `/stats/bests`, which reads the whole history. `bests` is at most one set an exercise: the workout's Best set when it beats that of every earlier workout; the first workout of an exercise has none, and editing, adding or deleting an older workout changes the answer. `GET /info`: `"workout_summaries": true`.

`GET /api/v1/programs/:id/rounds?offset&limit` (limit 12; above 52 is 52) answers `{"rounds": [{"began", "current", "workouts": [{"workout_id", "program_day_id", "day"}]}], "more"}`, newest round first, its workouts oldest first. A round ends where `done_day_ids` says it does, over the days as they are ordered now; a program with one workout day has a round for each time it is done. A removed or resting day keeps its place in finished rounds; a day cleared for good (30 days after removal) no longer marks where rounds end. `GET /info`: `"program_rounds": true`.

## Settings: plates, hidden food, less motion (additive)

`GET` and `PUT /settings` gain `plates_lbs` and `plates_kg` (`{"bar": 45, "sizes": [45, 35, 25, 10, 5, 2.5]}`, in that unit), `food_hidden` and `less_motion`. An account that never set them reads the standard sets and `false`. As with every setting, a field not sent is left alone; a plate set is replaced whole, kept largest first with each size once (bar 0 to 200, up to 20 sizes above 0). Hiding food deletes nothing. The JSON export's `settings` gains the four. `GET /info` advertises `"synced_preferences": true`.

## Workouts: change one part of a finished workout (additive)

| Request | Body | Answer |
|---|---|---|
| `PATCH /workouts/:id` | `{"name"?, "notes"?, "duration"?, "started_at"?, "tz_offset_minutes"?}` | the workout without `exercises` |
| `POST /workouts/:id/exercises/:exId/sets` | `{"client_id"?, "set_number"?, "reps", "weight", "duration", "distance", "rpe", "is_warmup"}` | `{"workout_id", "workout_exercise_id", "sets"}` |
| `PATCH /workouts/:id/sets/:setId` | the set fields to change | the same |
| `DELETE /workouts/:id/sets/:setId` | | the same; `workout_exercise_id` 0 when already gone |

`:exId` is the workout exercise's `id`, not `exercise_id`. A missing workout is `404 WORKOUT_NOT_FOUND`, a missing exercise or set `404 ENTRY_NOT_FOUND`, past 500 sets `422 TOO_MANY_WORKOUT_SETS`. A `name` sent is trimmed and may not be blank; `tz_offset_minutes` without `started_at` is ignored. A `client_id` already used or removed adds nothing. The exercise stays when its last set goes. Changes do not rewrite weight suggestions a program already holds from the workout. `PUT /workouts/:id` works as before. `GET /info` advertises `"workout_edits": true`.

## Food search: brands without their prefix, `no_numbers`; history gains `fiber` (additive)

`GET /food/search` and `/food/barcode/:code` take OpenFoodFacts' language prefix off brands (`xx:quaker` is `quaker`). A product with no energy, protein, carbohydrate or fat figure at all carries `"no_numbers": true`; one that says 0 does not. Each `GET /food/history` point gains `fiber`.

## Food: what is usually eaten, own foods, local hour (additive)

`GET /api/v1/food/usual?date=YYYY-MM-DD&hour=0-23` (the reader's day and hour; without them the account's zone decides) answers `{"user_id", "date", "hour", "usual", "yesterday", "own"}`. `usual` is up to 8 foods eaten within two hours of that hour in the last 42 days, by each entry's own local time (an entry at exactly noon, which is what an app stamps when it knows only the day, goes by its meal), most days first, each with the amount last logged. `yesterday` is that day's entries. `own` is up to 50 foods written by hand, each with an `id`. A food is `{"name", "brand", "meal", "calories", "protein", "carbs", "fat", "fiber", "servings", "serving_size", "serving_quantity", "serving_unit", "barcode", "image_url"}`, the fields of a new entry. `POST` and `PATCH /food` take `"own": true` to keep a food as the account's own, and `tz_offset_minutes`; without it the account's zone gives the offset. A later entry of the same name and brand without a barcode brings the own food up to its amount; an edit does so only with `"own": true`. An edit that does not move `logged_at` keeps the entry's offset. Entries logged before the upgrade get the account zone's offset once. `DELETE /food/own/:id` forgets an own food (`404 SAVED_FOOD_NOT_FOUND` when gone). The JSON export gains `own_foods`. `GET /info` advertises `"usual_food": true`.

## `GET /api/v1/stats/progress` (additive)

`?date=YYYY-MM-DD` (the reader's today; without it the account's zone decides; a bad one is `400 INVALID_DATE`). Answers `{"weeks", "lifts_4", "lifts_12", "lifts_52"}`. `weeks` is 52 Monday-based weeks, oldest first (`sets` and `muscles` count every set but warm-ups, timed ones too, and leave distance exercises out; `volume_lbs` counts sets with reps): `{"start", "workouts", "sets", "volume_lbs", "duration_seconds", "muscles": {"chest": 12}}`, each workout placed by its own recorded day; Each `lifts_*` is up to 6 exercises done most in that many weeks: `{"exercise_id", "name", "workouts", "start", "now", "points": [{"day", "est_1rm"}]}`, the estimate being the one the exercise pages use; bodyweight exercises have none. `GET /info` advertises `"training_progress": true`.

## Programs: change one part at a time, and `done_day_ids` (additive)

New requests change one part of a program and leave every other day, exercise and set with the id it had. `PUT /programs/:id` works as before.

| Request | Body |
|---|---|
| `PATCH /programs/:id` | `{"name"?, "notes"?}` |
| `PUT /programs/:id/day-order` | `{"ids": [dayId]}`; days not listed follow |
| `POST /programs/:id/days` | `{"client_id"?, "name"?, "is_rest_day"?, "position"?, "copy_of"?}` |
| `PATCH /programs/:id/days/:dayId` | `{"name"?, "is_rest_day"?}`; a rest day keeps its exercises, hidden |
| `DELETE /programs/:id/days/:dayId` | |
| `POST /programs/:id/days/:dayId/restore` | |
| `POST /programs/:id/days/:dayId/exercises` | `{"position"?, "exercises": [{"client_id"?, "exercise_id", "notes"?, "rest_seconds"?, "sets"?}]}` |
| `PATCH /programs/:id/days/:dayId/exercises/:exId` | `{"exercise_id"?, "notes"?, "rest_seconds"?, "sets"?}`; `sets` is the whole list, `{"id"?, "target_reps", "target_weight", "target_duration", "target_distance"}` |
| `DELETE /programs/:id/days/:dayId/exercises/:exId` | |
| `POST /programs/:id/days/:dayId/exercises/:exId/restore` | |
| `PUT /programs/:id/days/:dayId/order` | `{"exercises": [{"id", "superset_group"}]}`; exercises not listed follow |

Each answers `{"program_id", "name", "notes", "current_day_index", "done_day_ids", "day_ids", "days"}`, where `days` holds only the changed days. A missing program is `404 PROGRAM_NOT_FOUND`, a missing day or exercise row `404 ENTRY_NOT_FOUND`; removing what is already gone answers `200`. A `client_id` already used, or one whose row was removed, adds nothing. A removed day or exercise is left out of every read, export and count and can be restored for 30 days, with its ids, place, superset, waiting suggestions and, for a day, the workouts trained on it; the first change to the program after that clears it for good. A `name` sent is trimmed and may not be blank (`422 REQUIRED`). Two changes to the same field leave the later one; changes to different rows or fields keep both. A set named by `id` keeps the targets not sent. Changing a set's targets clears its waiting suggestion; swapping the exercise gives the row new sets, carried over only when both exercises have the same tracking type (else `sets` is required, `422 REQUIRED`). Every program read now carries `done_day_ids`, the days trained in the current round, and days and exercises added this way carry their `client_id`. `GET /info` advertises `"program_edits": true`.

## `GET /api/v1/exercises/last-sets` (additive)

The working sets of each exercise's most recent workout, for every exercise the caller has logged: `{"user_id": 1, "exercises": [{"exercise_id", "workout_id", "started_at", "tz_offset_minutes", "sets": [{"reps", "weight", "duration", "distance"}]}]}`. Weight is in lbs, duration in seconds, distance in meters. Warm-up sets are left out.
## Exercises: `image_url_end` (additive)

A catalog exercise now keeps its second picture, the end of the movement, as `image_url_end`. It is on
exercise reads and lists, on one workout or program read on its own, and on a listed program's due day.
Custom exercises have none, and the field is absent when empty. An existing install fills it with a
catalog sync that runs at the first start after the upgrade.

## Licence: MIT to AGPL-3.0 or later

Not an API change; it is here so the next release's notes carry it. Running Lyftr on your own server
stays free and nothing about it changes. Anyone who offers a modified version to others has to offer
its source. Versions released under MIT stay MIT. The name and artwork are covered by `BRAND.md`.

## `POST /api/v1/auth/register`, `GET /api/v1/info` — optional invite code and consent (additive, off by default)

Only on a server started with `INVITE_CODE` and/or `TERMS_URL` + `PRIVACY_URL`; with none of them
set nothing changes, and the new request fields are ignored. With `INVITE_CODE` set, the body
needs `invite_code` (`403 INVITE_CODE_INVALID` when missing or wrong). With the terms pair set,
it needs `"consent": true` (`422 CONSENT_REQUIRED`) and the time is stored on the account.
`/info` gains `invite_required: true`, `terms_url` and `privacy_url`, each present only when
configured.

## Food and weight: `client_id` on `POST /food` and `POST /weight` (additive)

Both take an optional `client_id`, a lowercase UUID (anything else is `422 INVALID_CLIENT_ID`). Saving with a `client_id` this user already used answers `200` with the entry saved the first time (not `201`) and changes nothing, so a client that lost the response can retry safely; a first save still answers `201`. Without one nothing changes. `PATCH /food/:id` and `PUT /weight/:id` ignore it. Entries now carry `client_id` in responses when they have one. The id is remembered when it stops naming a live entry: `DELETE /food/:id`, `DELETE /weight/:id`, `PUT /weight/:id` dropping another entry of the same day, and a `POST /weight` that overwrites the day's entry (which then holds the new id). A later `POST` with a remembered id answers `410 ENTRY_DELETED` and stores nothing. `GET /info` advertises `"log_client_id": true` so a client can tell an older server, which would save a second copy of a food entry.

## Workouts: `client_id` on `POST /workouts` (additive)

`POST /workouts` takes an optional `client_id`, a lowercase UUID (`^[0-9a-f]{8}-...$`; anything else is `422 INVALID_CLIENT_ID`). Saving a workout with a `client_id` this user already used answers `200` with the workout saved the first time (not `201`), creates nothing and stages no routine progression, so a client that lost the response can retry safely. Without one nothing changes. `PUT /workouts/:id` ignores it. `GET /info` advertises `"workout_client_id": true` so a client can tell an older server, which would save a second copy. Deleting a workout that was saved with a `client_id` remembers that id for the account: a later `POST /workouts` with it answers `410 WORKOUT_DELETED` and creates nothing, so a client still holding the save (its first answer lost) drops it instead of bringing the workout back.

## Import: `POST /import/preview` and `POST /import` (additive)

New, protected. Both take `multipart/form-data`: field `file` (a workout history CSV in the `set_rows` or `typed_set_rows` layout, up to 20 MB) and an
optional field `options`, JSON: `{"unit": "kg"|"lb", "timezone": "<IANA zone>", "mapping": {"<source name>": <exercise id> | {"new": {"muscle_group", "category", "equipment"}}}}`.
Nothing is stored between the two calls.
Layouts, by header: `set_rows` is `Date, Workout Name, Duration, Exercise Name, Set Order, Weight (kg|lb), Reps, Distance (meters), Seconds, Notes, Workout Notes, RPE`
(comma or semicolon delimited; Lyftr's own CSV export is this layout); `typed_set_rows` is `title, start_time, end_time, description, exercise_title, superset_id, exercise_notes, set_index, set_type, weight_kg|weight_lbs, reps, distance_km|distance_miles, duration_seconds, rpe`.

- Preview answers `format`, `unit`, `needs_unit`, `workouts`, `sets`, `first_date`, `last_date`, `already_imported`,
  `months` (`[{"month": "YYYY-MM", "workouts": n}]`, ascending, the file's own wall-clock months from the first to the last with empty ones as 0; additive, an older server omits it), `exercises` (`source_name`, `count`, `workouts`, `match` or null, up to 3 `suggestions`, `new_guess`) and `warnings`.
- Import answers `imported`, `skipped_duplicates`, `created_exercises`, `warnings`. It is refused whole (nothing written)
  when the file has no weight unit and none was sent (`400 IMPORT_UNIT_REQUIRED`), when a source name matches nothing and
  has no mapping (`400 IMPORT_EXERCISES_UNMAPPED`), or when a mapped id is not an exercise the caller may log
  (`400 UNKNOWN_EXERCISES`). Other codes: `IMPORT_FILE_MISSING`, `IMPORT_FORMAT_UNKNOWN` (422), `IMPORT_FILE_EMPTY` (422),
  `IMPORT_FILE_TOO_LARGE` (413), `IMPORT_FILE_TOO_COMPLEX` (422: over 64 columns, a 64 KB line, 2,000 exercise names or
  20,000 workouts), `IMPORT_OPTIONS_INVALID`.
- Slash dates: the order is read from the file when a day or month over 12 settles it (`IMPORT_DATE_ORDER_CONFLICT` if
  rows disagree). When every date fits both, preview answers `needs_date_order: true` and import needs
  `options.date_order` (`"dmy"` or `"mdy"`), else `400 IMPORT_DATE_ORDER_REQUIRED`.
- A workout is "already imported" when its import key matches, or one of the same name started in the same second, or
  its local clock time by its own stored offset reads as the file's (so a Lyftr export re-imports as skipped).
- Clock times in the file are read in `timezone`, else the account's zone. Weights are stored in lb. Importing the same
  file again skips workouts already imported (`workouts.import_key`, new column).
- `typed_set_rows` set types `failure`/`dropset` and unrecognised `Set Order` values import as normal sets, with one `set_type_flattened` warning per kind and its count; the warning's `detail` is always `dropset`, `failure` or `other`, whatever the file wrote. `W` is a warm-up.
- A POST that is not `multipart/form-data` answers `400 IMPORT_FILE_MISSING`. `GET /info` gains `data_import: true`, which clients read to show the import row. Behind your own reverse proxy, imports need a 20 MB request body and a 3 minute read timeout (the bundled nginx configs already set both on `/api/v1/import`).
  A workout over 500 sets is skipped with a `workout_too_large` warning.
  A workout dated before 1970-01-01 or more than a day ahead of the server's clock is skipped with a
  `workout_date_out_of_range` warning (`detail`: the first such date as the file wrote it). A set value over what a
  logged set may hold (duration 86400 s, distance 1,000,000 m, RPE 10) is left blank with `unreadable_value`, and so
  is a workout duration over 10 days.
## Tracking types: cardio and timed sets (additive)

Every exercise has a `tracking_type`, which says what a set of it asks for: `weight_reps` (default),
`reps`, `time`, `distance_time` or `time_weight`. Nothing existing changes shape; old clients ignore the
new fields and keep logging weight and reps.

- `Exercise` (list, get, and the exercise inside a workout or program) gains `tracking_type`, as the caller
  sees it, and `tracking_type_overridden` (present, `true`, only when the caller has overridden it).
  Catalog rows are typed by the sync (`cardio` is `distance_time`, `stretching` and `plank` are `time`, the
  rest `weight_reps`); the first boot after upgrading backfills the same rule.
- `POST /exercises` and `PUT /exercises/:id` take an optional `tracking_type`. A create without it takes the
  category's default; a PUT without it keeps the stored value. An unknown value is `422 INVALID_TAXONOMY`
  with `field: "tracking_type"`.
- New, protected: `PUT /exercises/:id/tracking-type` with `{ "tracking_type": "time" }` records the caller's
  own type for a catalog exercise; `DELETE` on the same path removes it. Both return the exercise. The
  choice is per account, never on the shared row. Your own custom exercise answers `400` (edit the exercise
  instead); another user's custom exercise or a missing id answers `404`.
- Program sets (`CreateProgramSetReq`, `ProgramSet`) gain `target_duration` (seconds) and `target_distance`
  (meters), both defaulting to 0.
- Logged sets: `duration` is now bounded to 0 to 86400 and `distance` to 0 to 1000000 (meters), and a value
  outside is `422`. The server does not clear fields a type does not use.
- The database gains `exercises.tracking_type`, `exercise_tracking_overrides` and
  `program_sets.target_duration` / `target_distance`.
## Data export: `GET /export` (additive)

New, protected: `GET /api/v1/export?format=json|csv` (`json` when omitted), the caller's own data as a download
(`Content-Disposition: attachment; filename="lyftr-export-YYYY-MM-DD.<ext>"`, the day being the account's today).
It streams, so it is exempt from the server's write deadline. If it fails after the first byte the connection is dropped
rather than ended cleanly, so a client sees a failed request, never a truncated file. Any other `format` is `400 INVALID_EXPORT_FORMAT`.

- `json`: the whole account. `{schema_version: 1, exported_at, app_version, units: {weight: "lb", distance: "m",
  duration: "s"}, settings, custom_exercises, workouts, programs, weight_logs, food_logs, saved_foods}`. Weights are
  lbs whatever the account's display unit. Every exercise reference carries the server's `id`, its `name` and a key that
  survives a move: `oedb_id` and `slug` for a catalog exercise, `custom_uuid` for one the user made. Exercise photos and
  the live-workout draft are not included.
- `csv`: workouts only, one row per set, in the `set_rows` layout (Lyftr imports it back unchanged), columns: `Date, Workout Name, Duration, Exercise Name, Set Order,
  Weight (kg|lb), Reps, Distance (meters), Seconds, Notes, Workout Notes, RPE, Superset, Tracking Type, Duration (s), UTC Offset`. The weight is in the account's unit, named
  in the header. `Date` is the wall clock where the workout happened (`YYYY-MM-DD HH:MM:SS`, from the workout's own
  `tz_offset_minutes`). `Duration` is `1h 5m` or `45m`. A warm-up set's `Set Order` is `W`; working sets count from 1.
  `Notes` is the exercise's note.
  `Superset` is the exercise's group number within the workout, empty when none. `Tracking Type` is the exercise's type for
  the account (`weight_reps`, `reps`, `time`, `distance_time`, `time_weight`); an import gives a new custom exercise that
  type and leaves an existing one as it is. `Duration (s)` is the exact workout length, read in preference to the rounded
  `Duration`. A workout with no exercises, or an exercise with no sets, is one row with the set fields empty. A text cell
  opening with `=`, `+`, `-`, `@`, tab or CR is written with a leading `'` (formula injection) and the importer strips
  exactly one. `UTC Offset` is the workout's `tz_offset_minutes` as `-05:00` (empty when unknown); with it the importer restores the exact instant and offset whatever the importing account's timezone. Files without the last four columns import as before.

`lyftr-api export --email <address> [--format json|csv] [--out <file>]` writes the same files from the server's shell.

## Exercise catalog: static snapshot only; `OEDB_BASE_URL` removed

open-exercise-db retired its hosted API. The catalog is now read only from its static snapshot
(`OEDB_CATALOG_URLS`, default GitHub Pages then the raw `catalog` branch); there is no API
fallback, and the snapshot is no longer refused for an old `published_at`.

- **Env:** `OEDB_BASE_URL` is gone. If it is still set, the backend logs once at startup that it
  is ignored; it no longer redirects the catalog or switches the default snapshot off.
  Self-hosted catalogs are served as a static mirror and named in `OEDB_CATALOG_URLS`.
- `GET /exercises` and `GET /exercises/:id` answer from the server's own copy of the catalog
  only, never by asking open-exercise-db.
- Catalog exercises' `image_url` becomes an absolute GitHub Pages URL
  (`https://cawlumm.github.io/open-exercise-db/v1/images/<id>.jpg`) after the first sync, which
  re-imports once because the catalog's `source` changed. Until then a row may still hold the
  old `…/api/v1/images/<id>` URL; `GET /media/exercise-thumbs/:id` accepts both.
- `GET /admin/seed-status`: `catalog_source` is always `"snapshot:<base url>"` (never `"api"`).

## Year in review: `GET /stats/year` (additive)

`GET /api/v1/info` gains `"year_review": true`, which clients read to know the endpoint exists.

New, protected: `GET /stats/year?year=YYYY`, one rollup of the caller's workouts for that calendar year, each workout
placed by its own recorded offset. An absent or invalid `year` (outside 2000 to next year) silently means the current
year in the account's zone, never a 400. Only working sets count (not warm-up, at least one rep). Weights are in lbs as
stored; `weeks` is Monday-based, starting at the Monday on or before Jan 1; `eligible` is `workouts >= min_workouts`.
`?locale=` localizes exercise names as it does on `/exercises`.

## Exercise history (additive)

`GET /api/v1/info` gains `"exercise_history": true`. Nothing existing changes: `/exercises/:id/history` and
`/exercises/:id/prs` answer exactly as before.

New, all protected, weights in lbs, warm-up sets and sets with `reps < 1` never counted, two blocks of the exercise in one
workout are one workout. `404 EXERCISE_NOT_FOUND` for another user's custom exercise, `400 INVALID_EXERCISE_ID` for a bad
id; an id nothing logged answers the empty shape. Bad query values fall back to their defaults and never fail the request.

- `GET /exercises/:id/summary`: `{workouts, bodyweight, last, best_set, est_1rm, records, bodyweight_records, recent,
  record_workout_ids, range_counts}`. `records` is the heaviest weight for 1, 3, 5, 8, 10 and 12 reps (a set counts for every
  n up to its reps); `est_1rm` is Epley over sets of 1-12 reps. `range_counts` keys are `"30"`, `"90"`, `"365"`, `"all"`.
- `GET /exercises/:id/progress?days=N`: `{bucket, points, last_started_at}`; `days` 1-3650, absent or invalid means all time.
  `bucket` is `workout`, or `week` (ISO weeks) and then `month` once a range holds more than 150 points.
- `GET /exercises/:id/workouts?offset=0&limit=20`: a plain array of workouts, newest first; `limit` 1-50, `offset` >= 0.

## Custom exercises (additive, one behaviour change)

A user can create exercises of their own, private to them. `GET /api/v1/info` gains `"custom_exercises": true`,
which clients read to know the endpoints below exist.

New, all protected:

- `POST /exercises` and `PUT /exercises/:id` (full replace), body
  `{name, muscle_group, equipment?, category?, secondary_muscles?, description?}`. `201`/`200` with the exercise.
  `equipment` defaults to `body-only`, `category` to `strength`. Slugs must be ones the catalog uses
  (`422 INVALID_TAXONOMY`, `params.field`): `muscle_group` and each of `secondary_muscles` one of
  `abdominals abductors adductors biceps calves chest forearms glutes hamstrings lats lower-back middle-back neck
  quadriceps shoulders traps triceps`; `equipment` one of `body-only barbell dumbbell machine cable kettlebells bands
  medicine-ball e-z-curl-bar exercise-ball foam-roll other` (not `none`: `body-only` says it); `category` one of
  `strength stretching plyometrics strongman powerlifting cardio olympic-weightlifting`. The single list is
  `packages/shared/src/utils/customExerciseTaxonomy.json`. `409 EXERCISE_NAME_TAKEN` (per user, case-insensitive, among
  non-archived), `409 CUSTOM_EXERCISE_LIMIT` (500 non-archived, `params.limit`), `403 EXERCISE_NOT_CUSTOM`
  for a catalog row.
- `POST /exercises/:id/archive`, `POST /exercises/:id/unarchive`: `200` with the exercise. Archiving hides it from
  lists and pickers; workouts and programs keep it. Nothing is ever deleted.
- `GET /exercises/:id/usage`: `{workouts, program_days}`, the caller's rows using it.
- `POST /exercises/:id/merge`, body `{into_id}`: moves the caller's workout and program rows to the target and
  archives the source. `{moved_workouts, moved_program_days, into}`. `400 INVALID_MERGE_TARGET` for itself, an
  archived exercise or one the caller cannot see. A later workout or program write that still names the merged
  exercise (a session begun before the merge) is stored against the merge target instead.
- `GET /exercises?mine=true`: only the caller's non-archived custom exercises, honouring `q`, `muscle_group`,
  `equipment`, `category`, `limit`, `page`.
- `PUT /exercises/:id/photo`: one optional photo per custom exercise. `multipart/form-data`, field `photo`
  (JPEG, PNG or WebP, decided by decoding, not by the part's `Content-Type`). `200` with the exercise. The route's
  body cap is 10 MB (the default is 1 MB). The server re-encodes to JPEG (quality 85, long edge at most 1600,
  never scaled up, transparency flattened on white), which drops EXIF and GPS, and makes a 192 px thumbnail.
  `422 PHOTO_INVALID` (not a readable image, or no `photo` field), `413 PHOTO_TOO_LARGE` (over 10 MB, over 26
  megapixels or a side over 12,000 px; refused from the header before decoding), `403 EXERCISE_NOT_CUSTOM`,
  `404 EXERCISE_NOT_FOUND`. A replace changes `photo_id` and deletes the old files.
- `DELETE /exercises/:id/photo`: removes the photo; idempotent `200` with the exercise.
- `GET /exercises/:id/photo?size=thumb|full[&v=<photo_id>]` (default `full`): the caller's own photo as
  `image/jpeg`, bearer auth (an `<img>` cannot send it, so clients fetch with the shared client). `404` for another
  user's exercise, a catalog exercise or one with no photo. `Cache-Control: private, max-age=31536000, immutable`
  when `v` equals the current `photo_id`, otherwise `private, no-cache`.

`GET /info` also gains `"custom_exercise_photos": true`.

Instructions (every exercise, catalog and custom):

- `Exercise` gains `instructions`, a list of strings, always sent (`[]` when there are none). Catalog exercises
  carry open-exercise-db's steps; a custom exercise carries its lines as the user typed them (trimmed, blank lines
  dropped, numbering left alone). `description` stays and is kept in step: the numbered join for catalog rows, the
  lines joined by `\n` for custom ones, so a client that only reads `description` is unchanged.
- `POST /exercises` and `PUT /exercises/:id` accept `instructions`. When present (even `[]`) it wins and
  `description` is derived from it; when absent, `instructions` is split from `description`. Limits: 30 lines
  (`422 INSTRUCTIONS_TOO_MANY`), 300 characters each (`422 INSTRUCTION_TOO_LONG`), 2000 together
  (`422 INSTRUCTIONS_TEXT_TOO_LONG`), no control characters (`422 INSTRUCTION_CONTROL_CHARS`; a tab is turned
  into a space first). All carry `params.max` where there is one.
- Migration: `exercises.instructions` and `exercise_translations.instructions` (JSON, default `[]`), filled once from
  `description`.

Creating safely:

- `POST /exercises` accepts `client_id`, a lowercase UUID chosen by the client (`422 INVALID_CLIENT_ID` otherwise).
  If the caller already has an exercise created with it, that exercise is returned with `200` and nothing is
  created, so a retry after a lost response is safe (even at the 500 cap, or when its name would now clash).
  Without it, every create is new, as before.
- Names drop zero-width characters and turn tabs into spaces before trimming. `EXERCISE_NAME_TAKEN` compares
  with Unicode case folding, so "Élan" and "élan" clash.

Merging:

- `GET /exercises/:id/usage?into=<id>` adds `shared_program_days`: program days that list both exercises.
- `POST /exercises/:id/merge` adds `combined_program_days` to its result. A program day that listed both ends up with
  one block: the first keeps its place, settings and superset and takes the other's sets after its own (numbered on);
  a superset left with one member is unlinked. Logged workouts keep both blocks.

Photos live in `exercise-photos/` beside the database (`<photo_id>.jpg` and `<photo_id>-thumb.jpg`), so backing up
the data directory covers them. They are removed when replaced, removed, or their owner deletes the account; merging
keeps the archived source's photo. Migration: `exercises.photo_id` (nullable, additive).

`Exercise` gains `is_custom` and `archived` (always sent), `merged_into_id` (only when merged) and `photo_id` (only
when the exercise has a photo). Exercises embedded in workouts and programs carry `is_custom` and `photo_id`.

Behaviour change: without `mine`, `GET /exercises` returns catalog exercises only, so a client that does not know
about custom exercises sees what it saw before. Another user's custom exercise answers `404 EXERCISE_NOT_FOUND`
on `GET /exercises/:id` (and `/prs`, `/history`), and as an `exercise_id` in a workout or program write it answers
`400 UNKNOWN_EXERCISES`.

Downgrading: the migration replaces the unique index on `exercises(name)` with one that covers catalog rows only.
An older binary's catalog upsert (`ON CONFLICT(name)`) fails against it, so roll back with a database backup
taken before the upgrade, not by running the old image on the migrated file.

## Refresh tokens are rotated and revocable; `POST /auth/logout` (additive, one behaviour change)

Every refresh token now carries a `jti` the server remembers. `POST /auth/refresh` spends the token it
is given and returns the next one, which clients already store. Tokens issued before this change have no
`jti` and keep working until their first refresh, which swaps them for a tracked one.

- Presenting a token that was already rotated within 30 seconds is served again (a retry after a lost
  response is not theft).
- Presenting one rotated longer ago answers `401 SESSION_EXPIRED` and ends **every** session of that
  account (its `token_version` moves on), access tokens included; the owner signs in again.
- `POST /auth/logout` with `{"refresh_token": "..."}` revokes that token (`200 {"logged_out": true}`; an
  invalid or unknown token also answers 200). Access tokens already issued run out their own hour.
  Afterwards `/auth/refresh` with that token answers `401 SESSION_INVALID`.

## `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout` are rate limited (additive)

Per client address, 10 requests at once then 10 a minute, separately for each route. `/auth/login` also
allows 5 at once then 5 a minute per account email. Over the limit: `429 RATE_LIMITED` with a
`Retry-After` header in seconds. The client address is the socket's, or `X-Forwarded-For` only when the
peer is loopback or a private address (the bundled nginx); a reverse proxy on a public address in front of
Lyftr must therefore sit on a private network with it, or every client looks like one address.

## Request bodies are capped (breaking for oversized requests)

Bodies over 1 MB (4 MB for `PUT /active-session` and workout/program writes) answer
`413 BODY_TOO_LARGE`. The server now also applies read/write/idle timeouts.

## `/admin/*` requires an administrator (breaking)

`POST /admin/sync-exercises` and `GET /admin/seed-status` answer `403 ADMIN_REQUIRED` unless the account's
`is_admin` is set. On upgrade the earliest-created account (never the demo account) becomes the admin; on
a fresh install the first account registered does. `GET /me` and the login/register `user` object gain
`is_admin`. There is no endpoint to grant the role; do it in the database
(`UPDATE users SET is_admin = 1 WHERE email = '...'`).

## The demo account cannot be changed or deleted (breaking, `DEMO_MODE=true` only)

With `DEMO_MODE` on, `PUT /me/password`, `PUT /me/email` and `DELETE /me` for `demo@lyftr.local` answer
`403 DEMO_ACCOUNT_PROTECTED`. Boot resets its password to the published one if it was changed.

## The server refuses to start in production with a published `JWT_SECRET` (breaking)

`ENV=production` now fails at startup if `JWT_SECRET` is empty or equals either example value. A
secret under 32 bytes logs a warning at startup. The root `.env.example` no longer ships a value;
generate one with `openssl rand -hex 32`.

## `DELETE /me` requires `current_password` (breaking)

The body must be `{"current_password": "..."}`. Without it the request is refused: `400` with no body
(`BODY_EMPTY`), `422` for an empty value, `401 WRONG_CURRENT_PASSWORD` for a wrong one. Nothing is
deleted until the password checks out. The demo account (when `DEMO_MODE` is on) answers
`403 DEMO_ACCOUNT_PROTECTED` before the password is looked at. The first-party app asks for the password
on the delete sheet.

## `GET /admin/seed-status` gains `catalog_source` and `catalog_generated_at` (additive)

Two new fields on the exercise-library status: `catalog_source` is where the last clean sync read
the catalog from, `"api"` or `"snapshot:<base url>"`, and `catalog_generated_at` is when that copy
was generated (RFC 3339). Both are `null` until a clean sync has recorded them. No existing field
changes. New env `OEDB_CATALOG_URLS` selects the static copies the sync reads before the API.

## Workout and program exercises gain `superset_group` (additive)

`GET /workouts/:id` and `GET /programs/:id` return `superset_group` on every exercise: an integer
when it is in a superset, `null` when not. Rows sharing a label are one superset, labelled 1, 2, …
in row order within a workout or a program day.

`POST`/`PUT /workouts` and `/programs` accept it per exercise (1–999). A label used by rows that are
not next to each other is refused with 422 `SUPERSET_NOT_CONTIGUOUS`; a label on one row only is
stored as `null`. Requests that do not send the field are handled as before:

- A create stores `null`.
- An update in which **no** exercise carries the key keeps the labels already stored, matched by
  exercise (and occurrence, for repeats), so a client that predates supersets does not unlink them
  by editing. If its edit leaves a label split across rows that are no longer adjacent, that label
  is dropped rather than the save refused. Send `"superset_group": null` explicitly to unlink.

## `GET /api/v1/exercises` no longer lists exercises removed from the upstream catalog

When a complete daily catalog pass no longer finds an exercise in open-exercise-db, it is left
out of list and search results (the offline fallback included), but it is never deleted.
`GET /exercises/:id`, its PRs and history, and every workout and routine that uses it still
return it, and logging a workout with it still works. It comes back if upstream lists it
again. A pass whose export is empty or holds under half the held catalog marks nothing and
is reported as failed (`POST /admin/sync-exercises` answers 503 `EXERCISE_CATALOG_UNREACHABLE`),
so it is retried. Translations in a language the catalog stops offering are removed after a
successful locale discovery, unless that would drop more than half of the languages held, in which case nothing is removed; the English text is unaffected. `/admin/seed-status` `count`
still includes hidden rows.

## `GET /api/v1/admin/seed-status` — gains sync status (additive)

`count` is unchanged. The response now also carries `syncing` (a catalog pass is running),
`last_synced_at` (when the last clean pass ended), `last_attempt_at` (when the last pass
started), `next_attempt_at` (when the scheduled pass runs next, null while one runs),
`last_failed`, and `last_failure` (`"unreachable"` for an open-exercise-db outage,
`"other"` for anything else, null when the last pass was clean). Times are RFC3339 UTC and
may carry fractional seconds; unknown ones are null. `last_synced_at`, `last_attempt_at` and
`last_failure` are kept in the database, so they survive a restart and are null only on an
install that has never finished a pass; `next_attempt_at` and `syncing` are the running
process's. A restart within 24 hours of a clean pass does not sync again: `next_attempt_at`
is then 24 hours after `last_synced_at`. Callers that read only `count` see no change.

## `POST /api/v1/admin/reset-exercises` removed; `POST /api/v1/admin/sync-exercises` imports the whole catalog

`reset-exercises` no longer exists and answers 404, so a caller using it to drop unreferenced
rows has nothing to call: the server now keeps the whole catalog. A background pass at boot
and every 24h, retried with backoff on failure, imports every open-exercise-db exercise in
English, then translations for every held exercise in each catalog language.

`sync-exercises` runs that same pass on demand. It now fills an empty install, `refreshed`
is the number of exercises the English pass recorded, and it covers every language, so it
takes longer, and answers 409 `EXERCISE_SYNC_RUNNING` if a pass (this call or the daily one) is already running. A pass that fails partway keeps what it wrote and answers 503
`EXERCISE_CATALOG_UNREACHABLE` (upstream) or a database error code. `GET
/admin/seed-status` `count` is the whole catalog once a pass has completed.

When the catalog lists fewer than half of the exercises the server holds, the pass cannot tell
a real mass removal from a truncated read, so it hides nothing and answers 409
`EXERCISE_CATALOG_SHRANK` (the scheduled pass logs the same and retries). Once the removal is
confirmed, `POST /admin/sync-exercises?confirm_removals=true` accepts that one pass. The query
parameter is additive; an empty catalog is still refused.

## Every error response — gains a stable `code` beside `error`

Additive: `error` is byte-identical to before and still authoritative for any caller that
ignores `code`. Every error body is now `{"error": "...", "code": "UPPER_SNAKE"}`, with an
optional `params` object when the sentence has variables. The first-party clients key their
own (localized) wording on `code` and fall back to `error`.

Codes (75). Every error has its own code with a fixed status; there is no generic
`BAD_REQUEST`, `NOT_FOUND` or `SERVICE_UNAVAILABLE`.

- Sign-in and session: `INVALID_CREDENTIALS`, `EMAIL_TAKEN`, `REGISTRATION_CLOSED`, `INVITE_CODE_INVALID` (`403`), `CONSENT_REQUIRED` (`422`),
  `PASSWORD_TOO_LONG`, `PASSWORD_UNCHANGED`, `WRONG_CURRENT_PASSWORD`, `ACCOUNT_NOT_FOUND`,
  `PASSWORD_CHANGED_ELSEWHERE`, `PASSWORD_CHANGED_SIGN_IN_AGAIN`,
  `EMAIL_CHANGED_SIGN_IN_AGAIN`, `SIGN_IN_REQUIRED`, `SESSION_INVALID`, `SESSION_EXPIRED`,
  `WRONG_TOKEN_TYPE`.
- Server: `INTERNAL_ERROR`, `DATABASE_BUSY`, `RATE_LIMITED`.
- Validation (`422`, and the violation codes inside it): `VALIDATION_FAILED`, `REQUIRED`,
  `INVALID_EMAIL`, `TOO_SHORT`, `TOO_LONG`, `TOO_MANY_ITEMS`, `BELOW_MINIMUM`,
  `NOT_ABOVE_MINIMUM`, `ABOVE_MAXIMUM`, `NOT_AN_OPTION`, `TOO_MANY_WORKOUT_SETS`,
  `TOO_MANY_PROGRAM_ROWS`, `INVALID_FIELD`.
- Request body (`400`): `INVALID_FIELDS`, `NOT_A_NUMBER`, `NOT_TEXT`, `NOT_TRUE_OR_FALSE`,
  `NOT_A_LIST`, `NOT_AN_OBJECT`, `BODY_WRONG_TYPE`, `BODY_NOT_JSON`, `BODY_EMPTY`,
  `BODY_UNREADABLE`.
- Resources: `INVALID_ID`, `INVALID_EXERCISE_ID`, `INVALID_PROGRAM_ID`, `INVALID_WORKOUT_ID`
  (`400`); `ENTRY_NOT_FOUND`, `SAVED_FOOD_NOT_FOUND`, `EXERCISE_NOT_FOUND`,
  `PROGRAM_NOT_FOUND`, `WORKOUT_NOT_FOUND` (`404`); `UNKNOWN_EXERCISES`, `NO_EXERCISE_CATALOG`
  (`400`); `EXERCISE_CATALOG_UNREACHABLE` (`503`, with `Retry-After: 2`); `EXERCISE_SYNC_RUNNING`, `EXERCISE_CATALOG_SHRANK` (`409`).
- Dates: `INVALID_DATE`, `INVALID_LOGGED_ON`, `INVALID_FROM_DATE`, `INVALID_TO_DATE` (`400`).
- Food: `FOOD_NAME_TOO_LONG`, `FOOD_BRAND_TOO_LONG`, `SERVING_SIZE_TOO_LONG`,
  `BARCODE_TOO_LONG`, `IMAGE_URL_TOO_LONG`, `SEARCH_TERM_REQUIRED`, `INVALID_BARCODE` (`400`);
  `PRODUCT_NOT_FOUND` (`404`); `FOOD_DATABASE_TIMEOUT`, `FOOD_DATABASE_UNREACHABLE`,
  `FOOD_SEARCH_UNAVAILABLE`, `BARCODE_LOOKUP_UNAVAILABLE` (`503`, with `Retry-After: 2`).
- Settings: `DISPLAY_NAME_CONTROL_CHARS`, `TIMEZONE_EMPTY`, `UNKNOWN_TIMEZONE` (`400`).

Parameters are JSON values: the length-limit codes carry `params.max` as a number,
`UNKNOWN_TIMEZONE` carries `params.timezone`, and the request-body codes (`NOT_A_NUMBER`,
`NOT_TEXT`, `NOT_TRUE_OR_FALSE`, `NOT_A_LIST`, `NOT_AN_OBJECT`) carry `params.field`, the
dotted JSON path of the field (`exercises.sets.weight`).

A `422` carries `params.violations`, one `{code, params}` per failed rule, with raw JSON
field names and limits as JSON numbers:

```json
{
  "error": "Email must be a valid email address. Password must be at least 8 characters in length.",
  "code": "VALIDATION_FAILED",
  "params": {
    "violations": [
      { "code": "INVALID_EMAIL", "params": { "field": "email" } },
      { "code": "TOO_SHORT", "params": { "field": "password", "min": 8 } }
    ]
  }
}
```

`PUT /api/v1/settings` and `PUT /api/v1/active-session` reject a field that breaks a rule
with `400` `INVALID_FIELDS`, the `400` twin of `VALIDATION_FAILED`: the same sentence and the
same `params.violations`, with the status those endpoints always had. Their body was
previously `BAD_REQUEST`, which no release shipped.

New codes may appear in later releases: treat an unknown `code` as "show `error`".

## `GET /api/v1/food/search`, `GET /api/v1/food/barcode/:code` — optional `locale` names the product in the reader's language

Both accept `?locale=<tag>` (`es`, `pt-BR`; only the primary language is used). Open Food Facts
holds a name per language, and the server now asks for the reader's, then English, then the
product's main name. A missing or malformed `locale` means `en`. The response shape is unchanged,
but a caller that never sends `locale` can see a different name: English is now preferred over the
product's main-language name, so a product whose `product_name` is Thai and whose English name is
"Homogenized Milk" is now named the latter.

Saving a favourite still matches on name and brand on the server, so a product saved without a
`barcode` from a Spanish and an English search is two favourites. The shared client now sends the
`barcode` when starring and matches on it first, which keeps barcoded products to one.

## `POST /api/v1/auth/register` — an address differing only in letter case is a duplicate

An address that differs from an existing account only in letter case (`Carter@example.com`
beside `carter@example.com`) now answers `409` `That email is already registered.`. It used
to answer `201` and create a second account.

Only ASCII letters fold. Stored spellings are never rewritten.

## `POST /api/v1/food`, `PUT /api/v1/food/:id` — `servings` is capped at 100

Anything above 100 is rejected with `422`. There was no ceiling before.

A single diary entry with 500 servings is a fat-fingered amount, not a meal, and it
dominates every total and chart it appears in for the rest of that day. `servings` is the
right thing to bound rather than the gram amount the client collects, because the
multiplier is what the macros are scaled by.

A caller sending `{"name":"Oats","meal":"breakfast","servings":500}` got a `201` and a
stored row; it now gets a `422`. Bulk importers writing large multipliers are the
realistic casualty — divide into separate entries, or scale the per-serving macros up and
the count down.

## `POST /api/v1/food`, `PUT /api/v1/food/:id`, `POST /api/v1/food/saved` — `name` and `brand` are trimmed before validation

Two consequences, one from each side of the trim.

A whitespace-only name is now refused. `{"name":"   ","meal":"breakfast"}` collapses to
`""`, which trips the `required` rule that was always there, so it answers `422` where it
used to answer `201` and store a row that rendered as nothing.

A name with surrounding whitespace now round-trips differently: `{"name":"  Oats  ",
"brand":" Quaker "}` returns `"Oats"` and `"Quaker"` in the response, not the string that
was sent. A caller matching stored names against its own records by exact string will
mismatch on anything it sent padded.

This is what makes one food one favourite — `saved_foods` carries
`UNIQUE(user_id, name, brand)`, and `"Oats"` and `"Oats "` are two rows to an index and
one food to a person.

## `POST /api/v1/food/saved` — a repeat star answers `200` with the existing row

Starring a food that is already starred returns `200`, not `201`, and the body is the row
that already existed rather than the one the request described.

So `POST {"name":"Oats","brand":"Quaker","calories":400}` after an earlier save with
`"calories":380` answers `200` carrying `calories: 380` and the first row's `id`. The
request's macros are discarded. That reads as a write that did not write, and it is the
one sharp edge in this change: there is no edit path on saved foods, so correcting a
favourite's macros means deleting it and saving it again.

A client branching on `201` to mean success stops seeing it. Treat `200` and `201` alike
and read the `id` out of the body.

Two more things follow from the unique index this added. Starring is now idempotent rather
than duplicating, which is the point. And the boot migration that made the index possible
**deletes duplicate rows**, keeping the lowest `id` in each `(user_id, name, brand)` group
— so a caller holding an id that lost that dedupe gets a `404` from
`DELETE /api/v1/food/saved/:id`. Duplicates could only arise from starring the same food
twice, so at most they differed in macros from two search hits for one product.

## `GET /api/v1/exercises` — taxonomy filters and values are slugs

`equipment`, `category` and `muscle_group` are hyphenated and lower-case now, in the
filter and in the response, and a boot migration rewrites the stored values in place.

The old values match nothing. `?equipment=body only` returned hundreds of rows and now
returns `[]` — a `200` with an empty list, not a `400`, so a caller gets silence rather
than an error. The full set that moved:

| was | is |
|---|---|
| `equipment=body only` | `body-only` |
| `equipment=e-z curl bar` | `e-z-curl-bar` |
| `equipment=medicine ball`, `exercise ball`, `foam roll` | `medicine-ball`, `exercise-ball`, `foam-roll` |
| `equipment=` (empty) | `none` |
| `category=olympic weightlifting` | `olympic-weightlifting` |
| `muscle_group=lower back`, `middle back` | `lower-back`, `middle-back` |

The strings inside `secondary_muscles` read as slugs too. One vocabulary, in the query and
in the payload, so a value out of a response can go straight back into a filter.

## `GET /api/v1/exercises`, `GET /api/v1/exercises/:id` — the catalog is served live from open-exercise-db

The 800-row copy of free-exercise-db that used to be seeded into the database on first
boot is gone. Exercises are now queried from an open-exercise-db instance and cached
locally as they are read.

For a third-party caller this is a different dataset behind the same two routes: different
names, different ids, different `description`, and `image_url` rebased onto the upstream
instance. Three specifics worth planning for:

- A fresh install starts with an empty table and fills as searches run, instead of
  answering with the whole library after a background seed.
- Rows are refreshed on read. `GET /api/v1/exercises/:id` for an id stored at beta.6 can
  return a different `description` and `image_url` under the same id, because
  materialising an upstream row upserts over the cached one.
- Results are no longer `ORDER BY name` when they come from upstream — they arrive in the
  order the catalog returned them. A caller that relied on alphabetical ordering must sort
  its own, and note the ordering differs depending on whether the upstream was reachable.

`exercise_id` foreign keys are unaffected: nothing deletes a row that workout or program
data references.

## `POST /api/v1/admin/sync-exercises` — `{"synced","total"}` became `{"refreshed"}`, and it no longer imports

Response fields `synced` and `total` are gone, replaced by `refreshed` — the number of
cached rows that picked up an upstream edit.

It is not a re-import any more. It re-reads rows this instance already holds; it does not
populate an empty one. A caller using this to fill a fresh install gets `{"refreshed":0}`
and an instance that is still empty — search populates the cache now, so there is nothing
to call. New failure mode: `400` with "This server has no exercise catalog configured."
when no upstream is set.
When the upstream is configured but cannot be reached, or answers with an error, it answers
`503` `EXERCISE_CATALOG_UNREACHABLE` "Couldn't reach the exercise catalog."; it used to
answer `400` "The request couldn't be read."

## `POST /api/v1/admin/reset-exercises` — `{"reset","message"}` became `{"cleared"}`, and it no longer re-seeds

Response fields `reset` and `message` are gone, replaced by `cleared`, a count.

The behaviour inverted. It used to wipe the `exercises` table and re-seed in the
background; it now deletes only cached rows that nothing references, and re-seeds nothing.
A caller using it as "rebuild my exercise library" gets a partly-emptied cache and no
rebuild. That is the safe direction — the old version wiped rows that workout history
pointed at — but it is not the same operation.

## `GET /api/v1/admin/seed-status` — `in_progress` removed

The body is `{"count": N}`. There is no `in_progress` any more, because there is no
background seed to be in the middle of.

A caller polling `data.in_progress` to wait for a seed to finish now reads `undefined`
forever and never exits its loop. `count` survives the rename but answers a different
question: how many catalog rows this instance has cached, not how large the library is.

## `POST /api/v1/auth/refresh` — a structurally valid refresh token can be refused

Refresh was stateless: a token with a good signature and `type: "refresh"` minted a new
pair. It is now checked against the account's token version, so two requests that returned
`200` return `401`:

- A refresh token for an account deleted since it was issued. It used to keep minting
  access tokens for the remainder of its 30 days.
- Any refresh token issued before that account's password changed, whether through
  `PUT /api/v1/me/password` or the `reset-password` CLI. Changing a password is now
  supposed to end other sessions, and that is the mechanism.

Tokens issued before this release survive the upgrade itself: they decode with no version
claim, which is normalised to match the column default. This is a deliberate security fix,
but it is a behaviour change a caller can observe, and a client holding a long-lived
refresh token must handle `401` by signing in again rather than retrying.

---

## Already shipped, unannounced

### `GET /api/v1/weight` — `from` / `to` accept a calendar day only

**Shipped in `v0.1.0-beta.6`, whose notes do not mention it.** It is kept here rather than
deleted because the file's rule is to delete an entry once a release's notes have carried
it, and nothing has. Fold it into the next release's notes as a late correction, then
delete it; do not present it as new.

Both bounds must be `YYYY-MM-DD`, and anything else is rejected with `400`.

Previously the endpoint accepted either a bare day or a full RFC3339 timestamp, and a
malformed bound was ignored rather than refused — so a typo silently returned the whole
history instead of the window that was asked for.

The two modes answered the same question through different columns: the day mode filters
on the day a row is filed under, the timestamp mode filtered on the instant. Those agree
until a user changes timezone, which is exactly when a range query matters. No in-tree
client ever sent the timestamp form.

A third-party caller sending `from=2026-04-25T12:00:00Z` gets a `400` and should send
`from=2026-04-25`. Ignoring a bad bound was itself a bug — answering a narrow question
with the entire history reads as data loss in reverse — so the rejection is deliberate.

---

## Not breaking, but visible

Not entries — nothing to fix on a caller's side — but worth a line in the notes because
somebody will see the change.

- **A revoked access token now answers `401` on the next request.** The auth middleware
  checks the token's session version against the account on every request, so a deleted
  account, or a session ended by a password or email change, is rejected on its next request
  instead of lingering until the token expires (an hour by default; reads used to come back empty and writes
  failed with a `500`). Clients already read a `401` as "try a refresh", and the refresh
  fails the same check, so they sign out. A caller holding a long-lived access token for a
  deleted or revoked account will now see the `401`.
- **Sign-in matches the address case-insensitively**, returning the spelling stored at
  registration. An install that already holds case-variant accounts keeps both: each still
  signs in with its exact spelling, and the boot log names them;
  `lyftr-api delete-account <exact address>` removes the one you do not want.
- **Every error message was rewritten into a sentence.** No status code, route, field name
  or field type moved. A caller regex-matching error *strings* will break, but error
  wording is not part of the contract and never was.
- **`serving_size` on food search and barcode results** reads `"100 g"` or `"100 ml"`
  instead of `"per 100g"`. A display label; the macro figures behind it are unchanged.
- **`DEMO_MODE` no longer defaults on in development.** A deployment default rather than an
  HTTP contract, and the published config docs already said `false`, but a dev instance
  that relied on signing in as `demo@lyftr.local` must now set `DEMO_MODE=true`.
- **`locale` on exercise text.** `GET /exercises`, `GET /exercises/:id`, the workout reads
  and writes and the program reads and writes accept an optional `locale` query parameter
  (a BCP-47 tag such as `es` or `es-MX`). Exercise `name` and `description` come back in
  that locale where this instance holds a translation, falling back field by field to the
  base language and then to English. With no `locale`, or a malformed one, responses are
  unchanged: English, status `200`. Local search also matches translated names in that
  locale.
  At startup and every 24 hours after, the instance re-reads every exercise it already holds
  in every language the catalog lists at oedb's `/api/v1/meta/locales`, English included:
  English through one export request, every other language with one request per 100
  exercises. That is how workout and program history follow a language switch and how
  upstream corrections arrive. No request triggers this pass or waits for it, and it adds no
  exercises the instance did not already hold. If the catalog cannot be reached, the pass is
  retried at the next interval and responses are served from what is already held. Nothing
  changes for an instance with no catalog configured.
