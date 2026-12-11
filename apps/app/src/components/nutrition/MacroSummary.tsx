import { View } from 'react-native'
import { formatNumber, useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { MACRO_TEXT } from './nutritionMeta'

interface Props {
  calories: number
  protein: number
  carbs: number
  fat: number
  /** Leading items that share the line (the diary row's meal tag). */
  lead?: React.ReactNode
  /** Trailing items (the logged amount). */
  trail?: React.ReactNode
}

// "520 kcal  P 38g  C 62g  F 12g" on one line, the macros as one group carrying their coloured
// dots. Wraps by whole items when the row is too narrow (a 320 phone), never mid-item.
export function MacroSummary({ calories, protein, carbs, fat, lead, trail }: Props) {
  const { t } = useTranslation()
  const num = (v: number) => formatNumber(v, { decimals: 0 })
  const macros = [
    [t('food.macro.proteinInitial'), protein, MACRO_TEXT.protein, 'food.macro.proteinSpoken'],
    [t('food.macro.carbsInitial'), carbs, MACRO_TEXT.carbs, 'food.macro.carbsSpoken'],
    [t('food.macro.fatInitial'), fat, MACRO_TEXT.fat, 'food.macro.fatSpoken'],
  ] as const
  return (
    <View className="mt-1 flex-row flex-wrap items-center gap-x-2.5 gap-y-1">
      {lead}
      <AppText variant="caption" color="secondary" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
        {t('food.macro.kcal', { n: num(Math.round(calories)) })}
      </AppText>
      <View className="flex-row items-center gap-2">
        {macros.map(([initial, value, color, spoken]) => (
          // The visible "P 38g" is a letter; the screen reader gets the word and the unit.
          <View key={initial} accessible accessibilityLabel={t(spoken, { n: num(value) })} className="flex-row items-center gap-1">
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
            <AppText variant="caption" color="secondary" style={{ fontVariant: ['tabular-nums'] }}>
              {t('food.macro.compact', { n: num(value), initial })}
            </AppText>
          </View>
        ))}
      </View>
      {trail}
    </View>
  )
}
