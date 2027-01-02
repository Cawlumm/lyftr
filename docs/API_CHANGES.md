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

## Since v1.1.0

- **The exercise list is built into the server.** With `OEDB_CATALOG_URLS` unset nothing is
  downloaded any more. On a new server `image_url`, `image_url_end`, `description` and
  `instructions` of a catalog exercise are empty. An existing server keeps what it holds.
- **Four catalog exercises have another name**, in English and Spanish: `battling-ropes` is Rope
  Waves, `bosu-ball-cable-crunch-with-side-bends` Half-Ball Cable Crunch With Side Bends,
  `prowler-sprint` Sled Sprint, `stairmaster` Stair Climber. Ids and slugs are as they were.
- **`GET /media/exercise-thumbs/:id`** answers 404, not 502, for a picture the server never made,
  unless `OEDB_CATALOG_URLS` names a catalog to fetch it from.
- **`GET /admin/seed-status`**: `catalog_source` is `built-in`, `catalog_generated_at` and
  `next_attempt_at` are null.
