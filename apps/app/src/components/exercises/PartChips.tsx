import { ScrollView, View, Platform } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { OptionChip } from '../ui/IconTileGroup'
import { haptic } from '../../lib/haptics'
import { partFilter, partOf, type BodyPart } from './words'

const TABS = { yours: 'yours', all: 'all' } as const

/** Yours, all, and a body part each: the row under an exercise list's search. */
export function PartChips({ yoursOn, yoursView, muscle, parts, onTab, onPart }: {
  /** The server can list what this person has done. */
  yoursOn: boolean
  yoursView: boolean
  muscle: string | null | undefined
  parts: readonly BodyPart[]
  onTab: (tab: 'yours' | 'all') => void
  onPart: (muscle: string) => void
}) {
  const { t } = useTranslation()
  const part = partOf(muscle)
  const yours = () => onTab(TABS.yours)
  const all = () => onTab(TABS.all)
  const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
    <OptionChip key={key} check={false} accessibilityRole="button" accessibilityState={{ selected: on }}
      // react-native-web does not turn accessibilityState into DOM attributes.
      {...(Platform.OS === 'web' ? { 'aria-pressed': on } : {})} label={label} on={on} onPress={() => { haptic.select(); onPress() }} />
  )
  return (
    <View role="group" aria-label={t('exercises.browse.chips')}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2 px-5 pb-2">
        {yoursOn ? chip(TABS.yours, t('exercises.browse.yours'), yoursView, yours) : null}
        {chip(TABS.all, t('exercises.browse.all'), !yoursView && !muscle, all)}
        {parts.map((p) => chip(p.value, t(p.labelKey), part?.value === p.value, () => onPart(partFilter(p))))}
      </ScrollView>
    </View>
  )
}
