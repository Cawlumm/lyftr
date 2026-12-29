import { Pressable, View } from 'react-native'
import { SlidersHorizontal } from './icons'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'

interface Props {
  /** How many filters are on. Zero is the plain button; more lights it up with the count. */
  active: number
  onPress: () => void
  /** Inside a search field: no edge of its own until something is on. */
  bare?: boolean
}

// The button beside a search field that opens the filters. The count is on the button
// itself so what is narrowing the list is visible without opening anything. Mirrors web
// ui/FilterButton.
export function FilterButton({ active, onPress, bare }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const on = active > 0
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? t('filters.buttonActive', { active }) : t('filters.button')}
      onPress={onPress}
      className={`h-[44px] w-[44px] items-center justify-center rounded-full border active:scale-95 ${
        on ? 'border-cta bg-cta' : bare ? 'border-transparent' : 'border-surface-border bg-surface-raised'
      }`}
    >
      <SlidersHorizontal size={16} color={on ? colors.ctaInk : colors.txSecondary} strokeWidth={2.2} />
      {on ? (
        <View className="absolute -right-1.5 -top-1.5 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1">
          <AppText variant="caption" className="text-[11px] font-semibold" style={{ color: '#ffffff' }}>
            {active}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  )
}
