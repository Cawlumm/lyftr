import { ReactNode } from 'react'
import { Platform, Text as RNText, TextProps, TextStyle } from 'react-native'
import { semanticInk, type SemanticTone } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'

// The ONLY sanctioned way to render text. The brand fonts (Outfit for display,
// Plus Jakarta Sans for body) are loaded per-weight in app/_layout.tsx — each weight
// is a separate fontFamily, so bare `font-bold`/`font-semibold` classNames silently
// fall back to the SYSTEM font. Routing all text through these variants is what
// actually puts the loaded fonts on screen (and keeps the type scale consistent
// with the web app: Outfit headings, Jakarta body, same token colors).

export type TextVariant =
  | 'display' // hero / brand moments (Outfit 800)
  | 'title' // page titles — the H1 (Outfit 700, 2xl)
  | 'heading' // card / modal headings (Outfit 700, lg)
  | 'subheading' // row titles, small headings (Jakarta 700, sm)
  | 'body' // default copy (Jakarta 500)
  | 'bodySemibold' // emphasized copy, button-ish text (Jakarta 600)
  | 'caption' // secondary small print (Jakarta 500, xs)
  | 'label' // labels above fields and figures (Jakarta 600)
  | 'numeric' // big metric values (Outfit 800, tabular)

export type TextColor =
  | 'primary'
  | 'secondary'
  | 'muted'
  | 'inverse'
  | 'brand'
  | 'success'
  | 'warning'
  | 'error'
  | 'white'

// Sizes in px: the design's numbers, and the phone's rem is 14.
const VARIANT: Record<TextVariant, [face: string, size: string]> = {
  display: ['font-display-heavy tracking-tight', 'text-[30px] leading-[34px]'],
  title: ['font-display tracking-tight', 'text-[29px] leading-[33px]'],
  heading: ['font-display', 'text-[20px] leading-[25px]'],
  subheading: ['font-sans-bold', 'text-[16px] leading-[21px]'],
  body: ['font-sans', 'text-[16px] leading-[23px]'],
  bodySemibold: ['font-sans-semibold', 'text-[15px] leading-[21px]'],
  caption: ['font-sans', 'text-[14px] leading-[19px]'],
  label: ['font-sans-semibold', 'text-[14px] leading-[19px]'],
  numeric: ['font-display-heavy', 'text-3xl'],
}

// A caller's own size replaces the variant's. Both in one class list would be settled by stylesheet
// order, not by who asked.
const OWN_SIZE = /(?:^|\s)text-(?:\[\d|xs\b|sm\b|base\b|lg\b|\d?xl\b)/

// Headings are real headings on both platforms: react-native-web renders role=heading +
// aria-level as <h1>/<h2>, native maps role=heading to the header accessibility trait.
const HEADING_LEVEL: Partial<Record<TextVariant, 1 | 2>> = { title: 1, heading: 2 }

const COLOR: Record<TextColor, string> = {
  primary: 'text-tx-primary',
  secondary: 'text-tx-secondary',
  muted: 'text-tx-muted',
  inverse: 'text-tx-inverse',
  brand: '',
  success: '',
  warning: '',
  error: '',
  white: 'text-white',
}

// The four semantic colours resolve per theme rather than to a fixed shade. They
// used to be text-error-400 and friends, which measure 2.8:1 (error) and 1.5:1
// (warning) on a light card, below WCAG AA — and mobile is light-first, so every
// field error and destructive label in the app was failing it. semanticInk is the
// one place those pairings are decided, and alertContrast.test.ts fails the build if
// any of them stops clearing AA.
const SEMANTIC: Partial<Record<TextColor, SemanticTone>> = {
  brand: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error',
}

// Small print defaults to the softer text color so callers don't have to repeat it.
const DEFAULT_COLOR: Record<TextVariant, TextColor> = {
  display: 'primary',
  title: 'primary',
  heading: 'primary',
  subheading: 'primary',
  body: 'primary',
  bodySemibold: 'primary',
  caption: 'secondary',
  label: 'secondary',
  numeric: 'primary',
}

// `fontVariant` has no NativeWind utility, so numeric gets it inline — tabular digits
// stop metric values from jittering as they tick (mirrors the web's tabular-nums).
const TABULAR: TextStyle = { fontVariant: ['tabular-nums'] }

// The large faces stand on a line shorter than their letters, and Android cuts what hangs below it off
// (the g of Progress). The room is given back, so nothing under it moves.
const TAIL: TextStyle | undefined = Platform.OS === 'android' ? { paddingBottom: 4, marginBottom: -4 } : undefined
const TIGHT: ReadonlySet<TextVariant> = new Set(['display', 'title'])

export interface AppTextProps extends TextProps {
  variant?: TextVariant
  color?: TextColor
  className?: string
  children?: ReactNode
  // Overrides the outline level without changing the look: a sheet's title keeps the
  // `title` size but is an h2, so the screen underneath keeps its one h1. Section titles are 2,
  // groups inside a section 3. Never accessibilityRole="header": react-native-web gives it no
  // level, which reads as a second h1.
  headingLevel?: 1 | 2 | 3
}

export function AppText({
  variant = 'body',
  color,
  className = '',
  style,
  headingLevel,
  ...rest
}: AppTextProps) {
  const { isDark } = useTheme()
  const key = color ?? DEFAULT_COLOR[variant]
  const tone = SEMANTIC[key]
  const inkStyle: TextStyle | undefined = tone
    ? { color: semanticInk[isDark ? 'dark' : 'light'][tone] }
    : undefined
  const styles = [variant === 'numeric' ? TABULAR : undefined, TIGHT.has(variant) ? TAIL : undefined, inkStyle, style].filter(Boolean)
  // A caller that names a role of its own (none, for a figure inside a button) gets no level either:
  // aria-level is only allowed on a heading.
  const level = 'role' in rest && rest.role !== 'heading' ? undefined : headingLevel ?? HEADING_LEVEL[variant]
  const [face, size] = VARIANT[variant]
  return (
    <RNText
      role={level ? 'heading' : undefined}
      aria-level={level}
      className={`${face} ${OWN_SIZE.test(className) ? '' : size} ${COLOR[key]} ${className}`}
      style={styles}
      {...rest}
    />
  )
}

// Convenience wrappers so call sites read like a type scale, not a prop soup.
type VariantlessProps = Omit<AppTextProps, 'variant'>

export function Body(props: VariantlessProps) {
  return <AppText variant="body" {...props} />
}

export function Label(props: VariantlessProps) {
  return <AppText variant="label" {...props} />
}

// Muted deliberately does NOT set a font size: existing callers size it via
// className (`text-xs`, etc.), and stacking a variant size class against theirs
// would leave the winner to stylesheet order rather than intent.
export function Muted({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <RNText className={`font-sans text-tx-secondary ${className}`}>{children}</RNText>
}
