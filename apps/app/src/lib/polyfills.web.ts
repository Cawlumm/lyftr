// Web entry for polyfills.ts. Browsers ship Intl.PluralRules, so the intl-pluralrules
// polyfill (a Hermes-only gap) is left out of the web bundle. So is the URL one: browsers have a whole
// `URL`, and the polyfill replaced it with a smaller one of some 20 KB.
import 'react-native-gesture-handler'
