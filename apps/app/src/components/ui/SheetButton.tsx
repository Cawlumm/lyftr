import { Pressable } from 'react-native'
import * as Haptics from 'expo-haptics'
import type { LucideIcon } from './icons'
import { useTheme } from '../../theme/useTheme'
import { semanticInk } from '../../theme/theme'
import { AppText } from './Typography'
import { SHEET_SOFT } from './sheetColors'

type Variant = 'muted' | 'neutral' | 'brandOutline' | 'primary' | 'destructive' | 'lose'

interface Props {
  label: string
  onPress: () => void
  variant?: Variant
  /** Optional leading icon (e.g. the action's glyph). */
  icon?: LucideIcon
  disabled?: boolean
  testID?: string
}

// The button at the foot of a sheet: a pill that fills its parent's width. Variants:
//  • primary      — the main button (the positive commit)
//  • destructive  — solid red, white (delete)
//  • lose         — no fill, red label (the way out that costs something, below a better one)
//  • neutral      — the sheet's soft fill (another thing to do here)
//  • brandOutline — soft fill, teal label (a choice of equals)
//  • muted        — no fill, quiet label (Cancel, Done)
const FILL: Record<Variant, string> = {
  muted: 'min-h-[48px] active:opacity-60',
  neutral: 'min-h-[52px] active:opacity-70',
  brandOutline: 'min-h-[52px] active:opacity-70',
  primary: 'min-h-14 bg-cta active:opacity-90',
  lose: 'min-h-[48px] active:opacity-60',
  destructive: 'min-h-14 bg-error-700 active:opacity-90',
}

export function SheetButton({
  label, onPress, variant = 'muted', icon: Icon, disabled = false, testID,
}: Props) {
  const { colors, isDark } = useTheme()
  const ink =
    variant === 'muted' ? colors.txSecondary
    : variant === 'neutral' ? colors.txPrimary
    : variant === 'brandOutline' ? colors.teal
    : variant === 'primary' ? colors.ctaInk
    : variant === 'lose' ? semanticInk[isDark ? 'dark' : 'light'].error
    : '#ffffff'
  const soft = variant === 'neutral' || variant === 'brandOutline'

  const press = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onPress()
  }

  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      onPress={press}
      disabled={disabled}
      style={soft ? { backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] } : undefined}
      className={`w-full flex-row items-center justify-center gap-2.5 rounded-full px-4 py-2 active:scale-[0.98] ${FILL[variant]} ${disabled ? 'opacity-50' : ''}`}
    >
      {Icon ? <Icon size={18} color={ink} strokeWidth={2.4} /> : null}
      <AppText variant="bodySemibold" className="shrink text-center" style={{ color: ink }}>{label}</AppText>
    </Pressable>
  )
}
