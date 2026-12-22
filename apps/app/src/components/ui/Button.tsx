import { useEffect, useRef, type ComponentRef } from 'react'
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native'
import { semanticInk, type SemanticTone } from '@lyftr/shared'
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
  /** `sm` is a 36px pill for actions beside content (Start, Edit); its tap area is still 44. `pill` is the 56px full-width
   *  rounded call to action that closes a step; disabled it goes quiet (muted fill) instead of faded. */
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
  /** A small button at the right margin of a page: its label ends there. The look moves, the tap area stays
   *  inside the parent, where Android still delivers touches. */
  flushEnd?: boolean
  className?: string
}

// The small button's look lives on an inner box (its pressable is padded out to the tap area),
// so press and hover come from the pressable's `hit` group instead of the element itself.
const SM_LOOK: Record<ButtonVariant, { bg: string; hover: string }> = {
  primary: { bg: 'bg-primary group-active/hit:bg-primary-pressed', hover: 'group-hover/hit:bg-primary-hover' },
  secondary: { bg: 'bg-surface-muted border border-surface-border', hover: 'group-hover/hit:bg-surface-border' },
  ghost: { bg: '', hover: 'group-hover/hit:bg-surface-muted' },
  danger: { bg: 'bg-error-500/10 border border-error-500/20', hover: 'group-hover/hit:bg-error-500/20' },
}

// px-3, the small button's own padding.
const SM_PAD = 12

const VARIANT: Record<ButtonVariant, { bg: string; hover: string; text: string; tone?: SemanticTone }> = {
  primary: { bg: 'bg-primary active:bg-primary-pressed', hover: 'hover:bg-primary-hover', text: 'text-white' },
  secondary: { bg: 'bg-surface-muted border border-surface-border', hover: 'hover:bg-surface-border', text: 'text-tx-primary' },
  ghost: { bg: '', hover: 'hover:bg-surface-muted', text: 'text-tx-muted' },
  // Label colour comes from the theme: text-error-400 on this tint measures 2.4:1 on a
  // light surface, and light is this app's default.
  danger: { bg: 'bg-error-500/10 border border-error-500/20', hover: 'hover:bg-error-500/20', text: '', tone: 'error' },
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
  flushEnd = false,
  className = '',
}: Props) {
  const { accent, isDark, colors, brand } = useTheme()
  const v = VARIANT[variant]
  const toneColor = v.tone ? semanticInk[isDark ? 'dark' : 'light'][v.tone] : undefined
  const isDisabled = disabled || loading
  const small = size === 'sm'
  const pill = size === 'pill'
  const quiet = pill && isDisabled && !loading
  const hit = touchTarget(44, 36, { disabled: isDisabled })
  // The pill call to action is navy with a white label on light and brand cyan with dark ink on dark: the
  // surface's own strongest text and inverse tokens, so a theme change moves it. Only a primary pill.
  const solidPill = pill && variant === 'primary' && !quiet
  const pillFill = isDark ? brand.cyanLight : colors.txPrimary
  const labelColor = quiet ? colors.txMuted : solidPill ? colors.txInverse : toneColor ?? (variant === 'primary' ? '#ffffff' : variant === 'ghost' ? (onSky ? colors.txSecondary : colors.txMuted) : colors.txPrimary)
  const labelCls = `shrink text-center font-sans-bold ${small ? 'text-[13px]' : pill ? 'text-base' : 'text-sm'} ${quiet || solidPill ? '' : v.text}`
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
      <ActivityIndicator color={solidPill ? colors.txInverse : variant === 'primary' ? '#fff' : accent} />
      {loadingTitle ? <Text numberOfLines={numberOfLines} className={labelCls} style={solidPill ? { color: labelColor } : toneColor ? { color: toneColor } : undefined}>{loadingTitle}</Text> : null}
    </>
  ) : (
    <>
      {icon ? <Icon icon={icon} size={16} color={labelColor} /> : null}
      <Text numberOfLines={numberOfLines} className={labelCls} style={quiet || solidPill || onSky ? { color: labelColor } : toneColor ? { color: toneColor } : undefined}>{title}</Text>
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
      style={small ? { ...hit.style, minHeight: TOUCH_MIN } : solidPill ? { backgroundColor: pillFill } : quiet ? { backgroundColor: QUIET_PILL[isDark ? 'dark' : 'light'] } : undefined}
      className={
        small
          ? `justify-center ${PRESS.control} ${isDisabled ? 'opacity-40' : ''} ${hit.outer} ${className}`
          : `${pill ? 'min-h-14 rounded-full px-6' : 'min-h-12 rounded-xl px-4'} py-2 flex-row items-center justify-center ${pill ? 'gap-2.5' : 'gap-2'} ${PRESS.control} ${quiet || solidPill ? '' : v.bg} ${isDisabled && !pill ? 'opacity-40' : ''} ${solidPill ? '' : interactive(v.hover, { disabled: isDisabled })} ${className}`
      }
    >
      {small ? (
        <View style={flushEnd ? { transform: [{ translateX: SM_PAD }] } : undefined} className={`min-h-9 min-w-11 flex-row items-center justify-center gap-1.5 rounded-xl px-3 ${SM_LOOK[variant].bg} ${isDisabled ? '' : SM_LOOK[variant].hover} ${hit.inner}`}>
          {content}
        </View>
      ) : (
        content
      )}
    </Pressable>
  )
}
