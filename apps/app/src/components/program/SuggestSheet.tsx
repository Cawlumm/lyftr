import { useId } from 'react'
import { Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { formatSet, shortExerciseName, useTranslation, weightShort, type EditableProgram, type ProgramOp } from '@lyftr/shared'
import { AppText, Button, Sheet, SheetHead, interactive } from '../ui'
import { Icon } from '../ui/Icon'
import { Check, X } from '../ui/icons'
import { noteSuggestions } from '../../shop/free'
import { useTheme } from '../../theme/useTheme'
import { ART } from '../progress/liftArt'

// The plate of a best.

/** The waiting new weights, taken or turned down one exercise at a time. */
export function SuggestSheet({ open, program, unit, onClose, onChange }: {
  open: boolean
  program: EditableProgram
  unit: 'lbs' | 'kg' | ''
  onClose: () => void
  onChange: (op: ProgramOp) => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const { height } = useWindowDimensions()
  const { colors, accent } = useTheme()
  const wUnit = weightShort(unit)
  // A line for each different suggestion: sets offered other numbers are agreed to on their own.
  const rows = program.days.flatMap((d) => d.exercises).flatMap((r) => {
    const lines = new Map<string, typeof r.sets>()
    for (const s of r.sets.filter((x) => x.suggested_reps != null)) {
      const offer = [s.target_reps, s.target_weight, s.suggested_reps, s.suggested_weight, s.suggested_is_pr].join()
      lines.set(offer, [...(lines.get(offer) ?? []), s])
    }
    return [...lines].map(([offer, sets]) => ({ key: `${r.key}:${offer}`, row: r, sets }))
  })
  // `took`: how many of the lines are agreed to. Nothing here is taken back.
  const resolve = (accept: string[], dismiss: string[], took: number) => {
    if (took) noteSuggestions(took)
    onChange({ t: 'resolve', accept, dismiss })
    if (accept.length + dismiss.length >= rows.reduce((n, r) => n + r.sets.length, 0)) onClose()
  }
  const all = rows.flatMap((r) => r.sets.map((s) => s.key))
  const say = (reps: number, weight: number) => formatSet({ reps, weight }, { unit: wUnit, t: t as never })

  return (
    <Sheet open={open && rows.length > 0} onClose={onClose} labelledBy={titleId}>
      <SheetHead title={t('programs.page.readyTitle')} titleId={titleId} onClose={onClose} closeLabel={t('programs.page.later')} />
      <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.6 }} contentContainerClassName="px-[22px]">
        {rows.map(({ key, row, sets }) => {
          const s = sets[0]
          const name = shortExerciseName(row.exercise?.name ?? '')
          const next = say(s.suggested_reps!, s.suggested_weight ?? s.target_weight)
          const keys = sets.map((x) => x.key)
          const numbers = sets.map((x) => x.set_number).join(', ')
          const best = sets.some((x) => x.suggested_is_pr)
          return (
            <View key={key} className="min-h-16 flex-row items-center gap-1 py-1">
              {best ? <Image source={ART.discBest} accessible accessibilityLabel={t('programs.page.best')} alt={t('programs.page.best')} style={{ width: 28, height: 28, marginRight: 6 }} /> : null}
              <View className="min-w-0 flex-1">
                <AppText variant="bodySemibold">{name}</AppText>
                <AppText variant="caption">
                  {t('programs.page.readySets', { count: sets.length, sets: numbers })}
                  {': '}
                  <AppText variant="caption" className="line-through opacity-70">{say(s.target_reps, s.target_weight)}</AppText>
                  {'  '}
                  <AppText variant="caption" color="primary" className="font-sans-heavy">{next}</AppText>
                </AppText>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('programs.page.accept', { weight: next, name })} onPress={() => resolve(keys, [], 1)}
                className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}>
                <Icon icon={Check} size="lg" color={accent} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('programs.page.keep', { name })} onPress={() => resolve([], keys, 0)}
                className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}>
                <Icon icon={X} size="md" color={colors.txSecondary} />
              </Pressable>
            </View>
          )
        })}
      </ScrollView>
      <View className="gap-1 px-[22px] pt-3">
        <Button size="pill" title={t('programs.page.useAll')} onPress={() => resolve(all, [], rows.length)} />
        <Button variant="ghost" title={t('programs.page.keepAll')} onPress={() => resolve([], all, 0)} />
      </View>
    </Sheet>
  )
}
