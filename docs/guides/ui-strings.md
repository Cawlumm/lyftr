# UI Strings

**The rule: screen copy goes through `t()`, with keys in `packages/shared/src/i18n/locales/en.json`.**

- Single points of truth: `i18n/index.ts` (init, language registry, `resolveLanguage`, and the picker's entries/order/label: `LANGUAGE_ORDER`, `languageChoiceLabel`), `stores/language.ts` (device-level preference), `i18n/catalog.test.ts` (key, placeholder and plural parity across locales).
- Words only phone mode says go in `i18n/locales/phoneWords/`, which the web does not load ([Phone or server](phone.md)); `catalog.test.ts` holds both sets to the same parity.
- The OS per-app language list is `supportedLocales` in `apps/app/app.json`, held to the registry by a mobile test; it only changes with an EAS build.
- Hermes has no `Intl.PluralRules`; `apps/app/src/lib/polyfills.ts` imports the polyfill.
- **The guard is lint.** `eslint-plugin-i18next` (`no-literal-string`) plus three `no-restricted-syntax` selectors fail mobile lint on a hard-coded string in JSX text or a string prop, and on copy passed to `apiErrorMessage`, `useAsyncAction`, `useServerList`, a `set…Error` setter or a `label`/`placeholder`/`title` default. Rule data is `packages/shared/i18n-lint.cjs`: a prop or word that is not copy is allowlisted there, once. A hit is copy to migrate, not something to silence (CONTRIBUTING.md, "Translations", has key-naming rules).
- Numbers and dates are never formatted through i18next (see Numbers & Locale).
