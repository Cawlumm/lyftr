import { useRef } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { SettingsRow, Sheet, SheetHead } from '../ui'
import { Jar } from './Jar'
import { useTargets } from './useTargets'
import { whole } from './words'

const JARS = [{ macro: 'protein', target: 'protein_target' }, { macro: 'carbs', target: 'carb_target' }, { macro: 'fat', target: 'fat_target' }] as const

// The day's figures, one tap from its number: the macros in jars, the targets and food over time.
export function DayNumbersSheet({ open, onClose, title, eaten, target, foods, onTargets, onOverTime }: {
  open: boolean
  onClose: () => void
  title: string
  eaten: number
  /** None where none was chosen (useTargets). */
  target?: number
  foods: readonly Record<typeof JARS[number]['macro'], number>[]
  /** Both are called once this sheet has gone: nothing is shown over one that is leaving. */
  onTargets: () => void
  onOverTime: () => void
}) {
  const { t } = useTranslation()
  const goals = useTargets()
  const next = useRef<(() => void) | null>(null)
  const leave = (to: () => void) => { next.current = to; onClose() }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => {
        const to = next.current
        next.current = null
        to?.()
      }}
    >
      <SheetHead title={title} sub={target === undefined ? `${whole(eaten)} ${t('food.day.eaten')}` : t('food.day.ofKcal', { eaten: whole(eaten), target: whole(target) })} onClose={onClose} />
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 10, gap: 8 }}>
        <View className="flex-row gap-1">
          {JARS.map((j) => <Jar key={j.macro} macro={j.macro} value={foods.reduce((n, f) => n + (f[j.macro] || 0), 0)} target={goals[j.target]} />)}
        </View>
        <View>
          <SettingsRow label={t('food.day.changeTargets')} chevron onPress={() => leave(onTargets)} />
          <SettingsRow label={t('food.day.overTime')} divider chevron href="/nutrition/trends" onPress={() => leave(onOverTime)} />
        </View>
      </ScrollView>
    </Sheet>
  )
}
