# Numbers & Locale

**The rule: the app stores canonical, the screen shows the user's notation, and one module owns the conversion both ways.**

Many locales write `12,5`, and on Android `decimal-pad` there is often no full stop at all, so stripping "anything that isn't a digit or a dot" makes decimals unenterable (#141). React Native's `ReactEditText` permits all keyboard input, so `keyboardType` constrains what is *drawn*, never what arrives — sanitizing is mandatory.

- DB, API, stores, arithmetic, and a numeric field's buffer: canonical `.`.
- Anything a person reads: the locale's notation.

## Single points of truth — do not add a fourth way to write a number

In `packages/shared/src/utils/number.ts`, imported from `@lyftr/shared`: **`sanitizeNumericInput(raw, mode)`** — typed text → canonical. Every numeric `TextInput` on mobile goes through it; there is no second copy.

**`formatNumber(n, { decimals, grouped })`** — the display half, stored number → the app language's notation (`12.5` / `12,5`), in the same module. A screen that needs a number for a reader calls it; a screen that writes its own is a second copy.

Spanish has two notations, so there the phone's region picks one: `62,5` in Spain, `62.5` in Mexico. `setNumberRegion` takes the region once, in `app/_layout.tsx`; nothing else asks for it.

## Gotchas

- **Numbers not for reading stay canonical** — SVG path data, keys, ids, query params. `ExerciseHistoryChart.tsx` builds its path from plain numbers in `monotonePath`; localise them and the parser reads the comma as a coordinate separator and the chart collapses.
- **Whitespace is never a separator.** `fr`, `ru`, `sv`, `pl`, `cs`, `fi`, `nb`, `uk` use a space as the *group* character and `expo-localization` passes it through; treating it as a candidate made a trailing space read as a decimal point.
- **Grouping is never detected.** A `TextInput` re-sends the whole field each keystroke, so `"1,"` arrives with nothing after it and is read as a decimal. `1,200` on en-US is `1.2` whether typed or pasted — they agree on purpose (pinned by `number.test.ts`).
- **Non-ASCII digits are folded arithmetically** (U+0660–0669, U+06F0–06F9), not via `normalize('NFKC')`, which folds fullwidth digits but leaves Arabic-Indic alone — a test with `１２` passes while the real case logs a weight of 0.
- **A locale-dependent test must say which locale it asserts.** `packages/shared` is plain `ts-jest` with no locale set, so an unlabelled test is an en-US test, the one locale where separator bugs never appear.
