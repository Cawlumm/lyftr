import { accents, semanticInk, palette, surfaces, type SurfaceTokens } from '@lyftr/shared'

// Light + dark palettes and brand tokens, imported from @lyftr/shared so the two apps
// cannot drift. Web consumes the same values as CSS custom properties (emitted by the
// addBase plugin in web/tailwind.config.ts); this is the RN-shaped view of them.

// What a surface does not say: the main button and whatever is picked (dark ink on light, cyan on
// dark), the teal of a quiet link, the one colour of a chart or bar, and a switch that is off
// (3:1 against the page and its white thumb). global.css holds the channels the classes read, and
// theme/mutedContrast.test.ts holds both copies to each other and to their contrast.
const ROLES = {
  light: { cta: '#0f172a', ctaHover: '#1e293b', ctaInk: '#ffffff', teal: '#005c72', series: '#0f7286', track: '#7a889f' },
  dark: { cta: '#38d8fb', ctaHover: '#7ae7fd', ctaInk: '#0f172a', teal: '#7ae7fd', series: '#38d8fb', track: '#5f7195' },
} as const

export type ThemeColors = SurfaceTokens & Record<keyof (typeof ROLES)['light'], string>

export const palettes: Record<'light' | 'dark', ThemeColors> = {
  light: { ...surfaces.light, ...ROLES.light },
  dark: { ...surfaces.dark, ...ROLES.dark },
}

// Brand tokens (same in both themes). `cyanEdge` is the darker cyan used for accents
// on light surfaces (matches the web login's link color).
export const brand = {
  cyan: palette.brand[500],
  // Solid fills that carry a white label or icon; white on cyan is 2.4:1, on this 5.0:1.
  primary: palette.brand[700],
  cyanLight: palette.brand[300],
  cyanEdge: accents.cyanEdge,
  violet: palette.violet[500],
  gradient: accents.gradient,
  success: palette.success[500],
  successSoft: palette.success[400],
  error: palette.error[500],
  errorSoft: palette.error[400],
  warning: palette.warning[500],
  warningSoft: palette.warning[400],
  // Near-black text for content sitting directly on a solid warning-500 fill (e.g.
  // "Apply all") — a named token instead of a repeated literal, and matches this
  // screen's other warningColor usages routing through brand/useTheme().
  warningText: accents.warningText,
}

// Ink for a weight change: loss reads green, gain red (zero is the caller's muted text).
export const trendInk = (change: number, mode: 'light' | 'dark') => semanticInk[mode][change < 0 ? 'success' : 'error']

// Re-exported so components import their theme from one place.
export { semanticInk }
