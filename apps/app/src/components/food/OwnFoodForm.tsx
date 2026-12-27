import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { storedFoodName, storedServingSize, useAsyncAction, useTranslation, type FoodPortion } from '@lyftr/shared'
import { AppText, FormField, FormPage, interactive } from '../ui'
import { ChevronDown, ChevronUp } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { NumberBox } from '../ui/NumberBox'
import { usePad } from '../ui/Pad'
import { whole } from './words'

const MACROS = ['protein', 'carbs', 'fat', 'fiber'] as const
type Macro = typeof MACROS[number]

interface Props {
  name: string
  calories?: string
  onBack: () => void
  onAdd: (food: FoodPortion) => Promise<void>
}

// Written by hand: a name and the calories, the rest folded. Kept under Mine.
export function OwnFoodForm({ name: startName, calories = '', onBack, onAdd }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [name, setName] = useState(startName)
  const [kcal, setKcal] = useState(calories)
  const [per, setPer] = useState('')
  const [macros, setMacros] = useState<Partial<Record<Macro, string>>>({})
  const [open, setOpen] = useState(false)
  const pad = usePad(['kcal', ...MACROS])
  const number = (v: string | undefined) => Number(v) || 0
  const save = useAsyncAction(async () => {
    await onAdd({
      name: name.trim() || storedFoodName(),
      calories: number(kcal),
      protein: number(macros.protein), carbs: number(macros.carbs), fat: number(macros.fat), fiber: number(macros.fiber),
      servings: 1,
      serving_size: per.trim() || storedServingSize(),
    })
  }, t('common.saveFailed'))

  return (
    <FormPage
      pad={pad}
      title={t('food.own.title')}
      subtitle={<AppText variant="caption">{t('food.own.subtitle')}</AppText>}
      onBack={onBack}
      error={save.error}
      primary={{ label: t('food.own.add', { kcal: whole(number(kcal)) }), busy: save.busy, disabled: !(number(kcal) > 0), onPress: () => { void save.run() } }}
    >
      <FormField label={t('food.own.name')} value={name} onChangeText={setName} />
      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-[120px] flex-1">
          <NumberBox pad={pad} id="kcal" name={t('food.add.kcalUnit')} label={t('food.diary.calories')} required value={kcal} onChange={setKcal} />
        </View>
        <View className="min-w-[120px] flex-1">
          <FormField label={t('food.own.per')} placeholder={t('food.own.perHint')} value={per} onChangeText={setPer} />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((v) => !v)}
        className={`min-h-14 flex-row items-center gap-2 border-t border-surface-border active:opacity-60 ${interactive('hover:opacity-80')}`}
      >
        <View className="min-w-0 flex-1">
          <AppText variant="subheading">{t('food.own.more')}</AppText>
          <AppText variant="caption">{t('food.own.moreHint')}</AppText>
        </View>
        {open ? <ChevronUp size={20} color={colors.txSecondary} /> : <ChevronDown size={20} color={colors.txSecondary} />}
      </Pressable>
      {open ? (
        <View className="flex-row flex-wrap gap-3">
          {MACROS.map((m) => (
            <View key={m} className="min-w-[120px] flex-1">
              <NumberBox pad={pad} id={m} name={t(`food.macro.${m}`).toLowerCase()} label={`${t(`food.macro.${m}`)} (g)`} value={macros[m] ?? ''} onChange={(v) => setMacros((all) => ({ ...all, [m]: v }))} />
            </View>
          ))}
        </View>
      ) : null}
    </FormPage>
  )
}
