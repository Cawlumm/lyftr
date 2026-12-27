// Flat-config ESLint (v9) for the Expo app, extending Expo's shared config
// (eslint-config-expo, SDK-54-matched v57). The `lint` script blocks on errors.
const expoConfig = require('eslint-config-expo/flat')
const i18next = require('eslint-plugin-i18next')
const i18nLint = require('../../packages/shared/i18n-lint.cjs')

module.exports = [
  ...expoConfig,
  {
    rules: {
      // eslint-config-expo 57 enables the new React-Compiler-oriented react-hooks v6
      // rules by default. They're valuable once we adopt the React Compiler, but fire
      // heavily on existing (pre-compiler) code and would block CI on style, not bugs.
      // Off for now — revisit as a deliberate pass when/if we turn the compiler on.
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/static-components': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      // Noise in RN JSX — apostrophes in copy render fine; web doesn't gate on it either.
      'react/no-unescaped-entities': 'off',
      // Advisory (surfaced, non-blocking) for the first pass; tighten after a cleanup.
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // The i18n guard: new screen copy goes through t() (CLAUDE.md, "UI Strings"). The
    // rule data lives in packages/shared/i18n-lint.cjs, shared with web.
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'src/testing/**'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': ['error', i18nLint.noLiteralString],
      'no-restricted-syntax': ['error', ...i18nLint.restrictedSyntax],
    },
  },
  {
    // The barrel puts every lucide icon in the bundle; src/components/ui/icons.ts says why.
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    ignores: ['src/components/ui/icons.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [
          { name: 'lucide-react-native', message: 'Import icons from src/components/ui/icons (add new ones there).' },
          // Each index requires every weight, and a required font file goes into the app.
          { name: '@expo-google-fonts/outfit', message: "Import one weight, e.g. '@expo-google-fonts/outfit/700Bold'." },
          { name: '@expo-google-fonts/plus-jakarta-sans', message: "Import one weight, e.g. '@expo-google-fonts/plus-jakarta-sans/700Bold'." },
        ],
      }],
    },
  },
  {
    // Playwright fixtures hand their value to the test through a callback named `use`,
    // which the hooks rules mistake for React's `use`.
    files: ['e2e/**/*.ts'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
  {
    ignores: ['dist/*', '.expo/*', 'playwright-report/*', 'test-results/*', 'node_modules/*', 'expo-env.d.ts'],
  },
]
