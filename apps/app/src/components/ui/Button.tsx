import { useEffect, useRef, type ComponentRef } from 'react'
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native'
import { semanticInk, type SemanticTone } from '@lyftr/shared'
import { palettes } from '../../theme/theme'
import { useTheme } from '../../theme/useTheme'
import type { LucideIcon } from './icons'
import { Icon } from './Icon'
import { QUIET_PILL } from './objects/hues'
import { interactive, PRESS, TOUCH_MIN, touchTarget } from './interaction'
import type { linkProps } from './link'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'md' | 'sm' | 'pill'

interface Props {
  title: string
  onPress?: () => void
  variant?: ButtonVariant
  loading?: boolean
  /** Shown beside the spinner while `loading`; without it the spinner stands alone. */
  loadingTitle?: string
  /** Cut the label to this many lines; unset lets it wrap. */
  numberOfLines?: number
  disabled?: boolean
  /** A disabled button that still takes a tap, to say why (scroll to the unmet field). It stays dimmed and is announced as disabled. */
  onDisabledPress?: () => void
  /** `sm` is a 36px pill for actions beside content (Start, Edit); its tap area is still 44. `pill` is the 56px call to
   *  action that closes a step. A main button that cannot be pressed goes quiet (muted fill) instead of faded. */
  size?: ButtonSize
  /** A 16px glyph left of the label, in the label's colour. */
  icon?: LucideIcon
  /** A 18px glyph right of the label (the pill's arrow), in the label's colour. */
  trailingIcon?: LucideIcon
  /** A button that opens a page: spread `linkProps(href, go)` so web renders a real <a>. Replaces `onPress`. */
  link?: ReturnType<typeof linkProps>
  /** The accessible name when it should say more than the visible title. */
  accessibilityLabel?: string
  /** A ghost button on the sky, where muted text is too faint to read. */
  onSky?: boolean
  /** The pill on a page that is dark in both themes: the light theme's dark fill is lost there. */
  onNight?: boolean
  /** A small button at the right margin of a page: its label ends there. The look moves, the tap area stays
   *  inside the parent, where Android still delivers touches. */
  flushEnd?: boolean
  className?: string
}

// The small button's look lives on an inner box (its pressable is padded out to the tap area),
// so press and hover come from the pressable's `hit` group instead of the element itself.
const SM_LOOK: Record<ButtonVariant, { bg: string; hover: string }> = {
  primary: { bg: 'bg-cta group-active/hit:bg-cta-hover', hover: 'group-hover/hit:bg-cta-hover' },
  secondary: { bg: 'bg-surface-muted', hover: 'group-hover/hit:bg-surface-border' },
  ghost: { bg: '', hover: 'group-hover/hit:bg-surface-muted' },
  danger: { bg: 'bg-error-500/10 border border-error-500/20', hover: 'group-hover/hit:bg-error-500/20' },
}

// The small button's own padding.
const SM_PAD = 14

// Every full-size button has the same 2px border, clear where none shows: two that share a row are
// then the same width (a border adds to a flex item's size).
const VARIANT: Record<ButtonVariant, { bg: string; hover: string; text: string; tone?: SemanticTone }> = {
  primary: { bg: 'border-transparent bg-cta active:bg-cta-hover', hover: 'hover:bg-cta-hover', text: 'text-cta-ink' },
  secondary: { bg: 'border-tx-primary', hover: 'hover:bg-surface-muted', text: 'text-tx-primary' },
  ghost: { bg: 'border-transparent', hover: 'hover:bg-surface-muted', text: 'text-tx-secondary' },
  // Label colour comes from the theme: text-error-400 on this tint measures 2.4:1 on a
  // light surface, and light is this app's default.
  danger: { bg: 'bg-error-500/10 border-error-500/20', hover: 'hover:bg-error-500/20', text: '', tone: 'error' },
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  loadingTitle,
  numberOfLines,
  disabled = false,
  onDisabledPress,
  size = 'md',
  icon,
  trailingIcon,
  link,
  accessibilityLabel,
  onSky = false,
  onNight = false,
  flushEnd = false,
  className = '',
}: Props) {
  const { accent, isDark, colors } = useTheme()
  const v = VARIANT[variant]
  const fill = onNight ? palettes.dark : colors
  const toneColor = v.tone ? semanticInk[isDark ? 'dark' : 'light'][v.tone] : undefined
  const isDisabled = disabled || loading
  const small = size === 'sm'
  const pill = size === 'pill'
  const main = variant === 'primary'
  const quiet = main && !small && isDisabled && !loading
  // The step-closing call to action takes its fill from the theme object, so it is one value on
  // both platforms; every other main button gets it from its classes, which also carry hover.
  const solidPill = pill && main && !quiet
  const hit = touchTarget(44, 36, { disabled: isDisabled })
  // Kept waiting on the sky, the muted surface is lost: onboarding's quiet fill.
  const quietFill = QUIET_PILL[isDark ? 'dark' : 'light']
  const labelColor = quiet ? colors.txSecondary : toneColor ?? (main ? fill.ctaInk : variant === 'ghost' ? colors.txSecondary : colors.txPrimary)
  const labelCls = `shrink text-center font-sans-bold ${small ? 'text-[14px]' : pill ? 'text-[17px]' : 'text-[16px]'} ${quiet ? '' : v.text}`
  const explains = disabled && !loading && !!onDisabledPress
  const ref = useRef<ComponentRef<typeof Pressable>>(null)
  // react-native-web's Pressable writes aria-disabled itself from `disabled`, after any prop we
  // pass, and a Pressable that is really disabled takes no tap. A button that still explains
  // itself has to be both, so on web the attribute is set on the element: it is what a screen
  // reader and Playwright's toBeDisabled read, and the button stays focusable (WAI-ARIA).
  const wrote = useRef(false)
  useEffect(() => {
    if (Platform.OS !== 'web') return
    const el = ref.current as unknown as HTMLElement | null
    if (!el) return
    if (explains) {
      el.setAttribute('aria-disabled', 'true')
      wrote.current = true
    } else if (wrote.current) {
      // Ours to clear only once nothing disables the button; a real disabled is React's own write.
      wrote.current = false
      if (!isDisabled) el.removeAttribute('aria-disabled')
    }
  }, [explains, isDisabled])
  const content = loading ? (
    // White only sits on the brand-filled primary; other variants keep the surface
    // background, where a white spinner would vanish on the light theme.
    <>
      <ActivityIndicator color={main ? colors.ctaInk : accent} />
      {loadingTitle ? <Text numberOfLines={numberOfLines} className={labelCls} style={toneColor ? { color: toneColor } : undefined}>{loadingTitle}</Text> : null}
    </>
  ) : (
    <>
      {icon ? <Icon icon={icon} size={16} color={labelColor} /> : null}
      <Text numberOfLines={numberOfLines} className={labelCls} style={quiet || solidPill || toneColor ? { color: labelColor } : undefined}>{title}</Text>
      {trailingIcon ? <Icon icon={trailingIcon} size={18} color={labelColor} /> : null}
    </>
  )
  return (
    <Pressable
      ref={ref}
      onPress={explains ? onDisabledPress : onPress}
      // Left unset (not false) so Pressable does not overwrite the disabled state announced below.
      disabled={explains ? undefined : isDisabled}
      accessibilityState={explains ? { disabled: true } : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      {...link}
      // PRESS.control is the standard press feedback for every tappable (see
      // CONVENTIONS.md "native feel") — it reads as native where hover states can't.
      // px-4 matters only when the button sizes to its own label. Nearly every caller
      // passes flex-1 or fills a column, so the padding is invisible there — but a
      // centred button with none had its text touching both edges.
      // The small pill stretches across its pressable (no items-center), so a button given flex-1
      // or a width shows that width; one that sizes to its label is the pill's width anyway.
      style={small ? { ...hit.style, minHeight: TOUCH_MIN } : solidPill ? { backgroundColor: fill.cta } : quiet ? { backgroundColor: quietFill } : undefined}
      className={
        small
          ? `justify-center ${PRESS.control} ${isDisabled ? 'opacity-40' : ''} ${hit.outer} ${className}`
          : `${pill ? 'min-h-14 px-6' : 'min-h-[52px] px-5'} rounded-full border-2 py-2 flex-row items-center justify-center ${pill ? 'gap-2.5' : 'gap-2'} ${PRESS.control} ${quiet || solidPill ? 'border-transparent' : v.bg} ${isDisabled && !quiet && !loading ? 'opacity-40' : ''} ${interactive(solidPill ? '' : v.hover, { disabled: isDisabled })} ${className}`
      }
    >
      {small ? (
        <View style={flushEnd ? { transform: [{ translateX: SM_PAD }] } : undefined} className={`min-h-9 min-w-11 flex-row items-center justify-center gap-1.5 rounded-full px-4 ${SM_LOOK[variant].bg} ${isDisabled ? '' : SM_LOOK[variant].hover} ${hit.inner}`}>
          {content}
        </View>
      ) : (
        content
      )}
    </Pressable>
  )
}
