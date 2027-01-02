// Web entry for polyfills.ts: nothing is needed. Browsers ship Intl.PluralRules (a gap of Hermes) and a whole
// `URL`, which the polyfill replaced with a smaller one of some 20 KB. gesture-handler is for the phone's
// navigation: no page of ours uses its gestures, and in the export it was 56 KB that nothing called.
export {}
