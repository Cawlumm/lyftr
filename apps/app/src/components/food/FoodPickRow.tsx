import { ActivityIndicator, Pressable, View } from 'react-native'
import { useTranslation, type FoodPortion } from '@lyftr/shared'
import { AppText, interactive } from '../ui'
import { Check, Plus } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { SHEET_SOFT } from '../ui/sheetColors'
import { useTheme } from '../../theme/useTheme'
import { FoodPhoto } from '../nutrition/FoodImage'
import { amountText, portionLine } from './words'

// One food to take: the name opens the amount, the plus writes it down as it stands.
export function FoodPickRow({ food, taken, busy, noNumbers, onOpen, onTake }: {
  food: FoodPortion
  taken: boolean
  busy?: boolean
  /** Nobody entered any figure: said, instead of 0. */
  noNumbers?: boolean
  onOpen: () => void
  onTake: () => void
}) {
  const { t } = useTranslation()
  const { colors, accent, isDark } = useTheme()
  const line = [food.brand, noNumbers ? t('food.add.noNumbers', { amount: amountText(food) }) : portionLine(food)].filter(Boolean).join(', ')
  return (
    <View className="min-h-[62px] flex-row items-center gap-3">
      <Pressable
        testID="food-result"
        accessibilityRole="button"
        accessibilityLabel={`${food.name}, ${line}`}
        onPress={onOpen}
        className={`min-h-[58px] min-w-0 flex-1 flex-row items-center gap-3 rounded-xl py-1.5 ${PRESS.row} ${interactive('hover:opacity-80')}`}
      >
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{food.name}</AppText>
          <AppText variant="caption">{line}</AppText>
        </View>
        {/* Only a food with a photo gives it room. */}
        {food.image_url ? <View className="h-12 w-12"><FoodPhoto key={food.image_url} src={food.image_url} size={48} /></View> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('food.add.take', { name: food.name })}
        accessibilityState={{ selected: taken, busy }}
        aria-pressed={taken}
        onPress={onTake}
        disabled={busy}
        style={taken ? undefined : { backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
        className={`h-12 w-12 items-center justify-center rounded-full ${taken ? 'bg-cta' : ''} ${PRESS.control}`}
      >
        {busy ? <ActivityIndicator color={accent} />
          : taken ? <Check size={22} color={colors.ctaInk} />
            : <Plus size={22} color={colors.teal} />}
      </Pressable>
    </View>
  )
}
