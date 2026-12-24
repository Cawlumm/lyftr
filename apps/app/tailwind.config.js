/** NativeWind (Tailwind for RN). Tokens (ported from the retired web app) +
 *  global.css. Surface/text tokens resolve from CSS variables (see global.css) so
 *  they flip between light + dark exactly like the web app; brand colors are
 *  theme-independent literals. */
const breakpoints = require('./src/theme/breakpoints.json')

module.exports = {
  // Class strategy: the .dark class is toggled by NativeWind's colorScheme,
  // driven from useThemeStore in app/_layout.tsx (mirrors web's `.dark` toggle).
  darkMode: 'class',
  content: ['./app/**/*.{js,ts,jsx,tsx}', './src/**/*.{js,ts,jsx,tsx}'],
  presets: [require('nativewind/preset')],
  // hover: only under (hover: hover) and (pointer: fine), so a tap in a phone browser does
  // not leave a hover colour stuck on. Native never matches that media query.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      // The same file useBreakpoint reads, so sm:/lg: classes and the hook cannot drift.
      screens: Object.fromEntries(Object.entries(breakpoints).map(([k, v]) => [k, `${v}px`])),
      // Brand fonts (loaded in app/_layout.tsx via @expo-google-fonts). Each WEIGHT is
      // its own family name in Expo, so Tailwind's `font-bold` (fontWeight) does
      // nothing useful with them — weight is picked by choosing the family. These
      // classes exist for the Typography primitives in src/components/ui/Typography.tsx;
      // screens should use those primitives rather than these classes directly.
      fontFamily: {
        display: 'Outfit_700Bold',
        'display-heavy': 'Outfit_800ExtraBold',
        sans: 'PlusJakartaSans_500Medium',
        'sans-semibold': 'PlusJakartaSans_600SemiBold',
        'sans-bold': 'PlusJakartaSans_700Bold',
        'sans-heavy': 'PlusJakartaSans_800ExtraBold',
      },
      // The design's corners and page margin, in px: the phone's rem is 14.
      borderRadius: { xl: '14px', '2xl': '20px', '3xl': '28px' },
      spacing: { 5: '20px' },
      colors: {
        // Surfaces + text resolve from CSS vars (global.css) → theme-aware.
        surface: {
          base: 'rgb(var(--surface-base) / <alpha-value>)',
          raised: 'rgb(var(--surface-raised) / <alpha-value>)',
          overlay: 'rgb(var(--surface-overlay) / <alpha-value>)',
          border: 'rgb(var(--surface-border) / <alpha-value>)',
          muted: 'rgb(var(--surface-muted) / <alpha-value>)',
        },
        tx: {
          primary: 'rgb(var(--tx-primary) / <alpha-value>)',
          secondary: 'rgb(var(--tx-secondary) / <alpha-value>)',
          muted: 'rgb(var(--tx-muted) / <alpha-value>)',
          inverse: 'rgb(var(--tx-inverse) / <alpha-value>)',
        },
        cta: {
          DEFAULT: 'rgb(var(--cta) / <alpha-value>)',
          hover: 'rgb(var(--cta-hover) / <alpha-value>)',
          ink: 'rgb(var(--cta-ink) / <alpha-value>)',
        },
        focus: 'rgb(var(--focus-ring) / <alpha-value>)',
        // Brand — electric cyan (from web tailwind.config)
        brand: {
          50: '#e0f9ff',
          100: '#b0f1fe',
          200: '#7ae7fd',
          300: '#38d8fb',
          400: '#0ecef7',
          500: '#00b8d9',
          600: '#0099b8',
          700: '#007a96',
          800: '#005c72',
          900: '#003d4d',
          DEFAULT: '#00b8d9',
        },
        // Solid fills under a white label (brand-700/800/900): white on it is 5.0:1. Tints and accents stay brand-500.
        // Selected-state borders, dots and marks that carry no label: 3:1+ on every surface in both themes.
        accent: 'rgb(var(--focus-ring) / <alpha-value>)',
        primary: { DEFAULT: '#007a96', hover: '#005c72', pressed: '#003d4d' },
        violet: { 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed', DEFAULT: '#8b5cf6' },
        success: { 400: '#4ade80', 500: '#22c55e', DEFAULT: '#22c55e' },
        warning: { 400: '#facc15', 500: '#eab308', DEFAULT: '#eab308' },
        error: { 400: '#f87171', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c', DEFAULT: '#ef4444' },
      },
    },
  },
  plugins: [],
}
