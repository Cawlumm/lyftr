import type { Ref } from 'react'
import { Pressable, View, type PressableInstance } from 'react-native'
import type { LucideIcon } from './icons'
import { useTheme } from '../../theme/useTheme'
import { Icon, type IconSize } from './Icon'
import { PRESS, TOUCH_MIN, touchTarget } from './interaction'

type IconButtonVariant = 'brand' | 'danger' | 'ghost' | 'secondary' | 'solid'

interface Props {
  icon: LucideIcon
  /** Accessibility label — required, the button has no visible text. */
  label: string
  onPress?: () => void
  variant?: IconButtonVariant
  size?: IconSize
  disabled?: boolean
  /** On the sky, at the left edge of the page: its glyph sits on the margin (the tap area stays inside
   *  it) and is dark enough to read there. */
  onSky?: boolean
  /** The glyph's colour on a coloured ground, where the theme's cannot be read. */
  color?: string
  className?: string
  /** For a caller that has to put focus back on the button after re-rendering it. */
  ref?: Ref<PressableInstance>
}

const BOX: Record<IconSize, { px: number; cls: string }> = {
  sm: { px: 32, cls: 'w-8 h-8 rounded-full' },
  md: { px: 40, cls: 'w-10 h-10 rounded-full' },
  lg: { px: 48, cls: 'w-12 h-12 rounded-full' },
}

const SKY_GLYPH = 24

const VARIANT: Record<IconButtonVariant, { bg: string; hover: string }> = {
  brand: { bg: 'bg-surface-muted', hover: 'group-hover/hit:bg-surface-border' },
  danger: { bg: '', hover: 'group-hover/hit:bg-error-500/10' },
  ghost: { bg: '', hover: 'group-hover/hit:bg-surface-muted' },
  secondary: { bg: 'bg-surface-muted', hover: 'group-hover/hit:bg-surface-border' },
  solid: { bg: 'bg-cta', hover: 'group-hover/hit:bg-cta-hover' },
}

// Mirrors web ui/IconButton (same variants/sizes; onPress + accessibilityLabel
// instead of onClick + aria-label). Container styling is className; the icon's
// stroke is an SVG prop, so its color resolves from the theme.
export function IconButton({
  icon,
  label,
  onPress,
  variant = 'ghost',
  size = 'sm',
  disabled = false,
  onSky = false,
  color,
  className = '',
  ref,
}: Props) {
  const { colors, brand, accent, isDark } = useTheme()
  const iconColor: Record<IconButtonVariant, string> = {
    brand: accent,
    // errorSoft reads well on dark but washes out on light — same split as AuthError.
    danger: isDark ? brand.errorSoft : brand.error,
    ghost: onSky ? colors.txSecondary : colors.txPrimary,
    secondary: colors.txPrimary,
    solid: colors.ctaInk,
  }
  const box = BOX[size]
  const hit = touchTarget(box.px, box.px, { disabled })
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={onSky ? [hit.style, { minWidth: TOUCH_MIN, minHeight: TOUCH_MIN }] : hit.style}
      className={`items-center justify-center ${PRESS.control} ${disabled ? 'opacity-40' : ''} ${hit.outer} ${className}`}
    >
      <View
        // The glyph's own box is moved 6px past the margin: that is the air a chevron carries in it.
        style={onSky ? { transform: [{ translateX: -(box.px - SKY_GLYPH) / 2 - 6 }] } : undefined}
        className={`items-center justify-center ${box.cls} ${VARIANT[variant].bg} ${disabled || color ? '' : VARIANT[variant].hover} ${hit.inner}`}
      >
        <Icon icon={icon} size={onSky ? SKY_GLYPH : size} color={color ?? iconColor[variant]} />
      </View>
    </Pressable>
  )
}
