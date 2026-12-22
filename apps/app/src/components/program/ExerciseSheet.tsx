import { useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import {
  formatSet, liftKindOf, platesFor, semanticInk, trackingTypeOf, useTranslation, uuidV4, weightShort,
  type EditRow, type EditTarget, type RowPatch,
} from '@lyftr/shared'
import { AppText, Sheet, SheetHead } from '../ui'
import { Icon } from '../ui/Icon'
import { List, Trash2, X } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { SheetBar } from '../ui/SheetBar'
import { SheetPill } from '../ui/SheetPill'
import { UnitQuestion } from '../settings/UnitQuestion'
import { asked, LINES, SetLine, storedOf, textOf, useTyping, type Line, type Stored, type Typed } from '../workouts/setLines'
import { useKept } from '../workouts/finished/useKept'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'

type Draft = { set: EditTarget; typed: Typed }

interface Props {
  row: EditRow | null
  onClose: () => void
  /** Only what was changed. */
  onChange: (patch: RowPatch) => void
  onRemove: () => void
  onSwap: () => void
  onNote: () => void
  /** Pairing with a neighbour, or coming apart from it; absent for a day of one exercise. */
  superset?: { label: string; press: () => void }
}

/** One exercise of a program day: its targets, saved as the sheet closes. */
export function ExerciseSheet({ row, ...rest }: Props) {
  const [kept, opening] = useKept(row)
  return kept ? <ExerciseForm key={opening} open={!!row} row={kept} {...rest} /> : null
}

function ExerciseForm({ open, row, onClose, onChange, onRemove, onSwap, onNote, superset }: Omit<Props, 'row'> & { open: boolean; row: EditRow }) {
  const { t } = useTranslation()
  const titleId = useId()
  const settings = useSettingsStore((s) => s.settings)
  const unit = settings.weight_unit
  const known = useUnitKnown()
  const restOn = settings.rest_enabled ?? true
  const { isDark, colors } = useTheme()
  const { height } = useWindowDimensions()
  const storedFor = (set: EditTarget): Stored => ({ weight: set.target_weight, reps: set.target_reps, duration: set.target_duration ?? 0, distance: set.target_distance ?? 0 })
  const ask = asked(trackingTypeOf(row.exercise), row.sets.map(storedFor))
  const [start] = useState(() => String(row.rest_seconds ?? 0))
  const [drafts, setDrafts] = useState<Draft[]>(() => row.sets.map((set) => ({ set, typed: {} })))
  const [rest, setRest] = useState(start)
  const same = (list: Draft[]) => list.every((d) => LINES.every((l) => storedOf(l, storedFor(d.set)[l], d.typed) === storedOf(l, storedFor(list[0].set)[l], list[0].typed)))
  const [each, setEach] = useState(() => !same(drafts))
  const [at, setAt] = useState(0)
  const { typing, setTyping, on } = useTyping<Line | 'sets' | 'rest'>()
  const shown = drafts[Math.min(at, drafts.length - 1)]

  const values = (d: Draft): Stored => {
    const stored = storedFor(d.set)
    return Object.fromEntries(LINES.map((l) => [l, storedOf(l, stored[l], d.typed)])) as Stored
  }
  const sets = (): EditTarget[] => drafts.map((d) => {
    const v = values(d)
    const stored = storedFor(d.set)
    return {
      ...d.set,
      ...(v.weight !== stored.weight ? { target_weight: v.weight } : {}),
      ...(v.reps !== stored.reps ? { target_reps: v.reps } : {}),
      ...(v.duration !== stored.duration ? { target_duration: v.duration } : {}),
      ...(v.distance !== stored.distance ? { target_distance: v.distance } : {}),
    }
  })
  const patch = (): RowPatch => {
    const next = sets()
    const changed = next.length !== row.sets.length || next.some((s, i) => s.key !== row.sets[i].key
      || s.target_reps !== row.sets[i].target_reps || s.target_weight !== row.sets[i].target_weight
      || s.target_duration !== row.sets[i].target_duration || s.target_distance !== row.sets[i].target_distance)
    return {
      ...(changed ? { sets: next } : {}),
      ...(rest !== start ? { rest_seconds: Math.round(Number(rest) || 0) } : {}),
    }
  }
  const save = () => {
    const changed = patch()
    if (Object.keys(changed).length) onChange(changed)
  }
  const done = () => { save(); onClose() }
  const then = (act: () => void) => () => { save(); act() }

  const fresh = (from: Draft): Draft => {
    const key = uuidV4()
    const { id: _id, suggested_reps: _r, suggested_weight: _w, suggested_is_pr: _p, ...targets } = from.set
    return { set: { ...targets, key }, typed: from.typed }
  }
  const count = (n: number) => setDrafts((list) => (n <= list.length ? list.slice(0, Math.max(1, n)) : [...list, ...Array.from({ length: n - list.length }, () => fresh(list[list.length - 1]))]))
  const write = (line: Line, text: string) => setDrafts((list) => list.map((d, i) => (!each || i === Math.min(at, list.length - 1) ? { ...d, typed: { ...d.typed, [line]: { text, unit } } } : d)))
  // Back to one target: every set takes the one being looked at.
  const oneTarget = () => {
    const v = values(shown)
    const text = (l: Line) => ({ text: textOf(l, v[l], {}, unit), unit })
    setDrafts((list) => list.map((d) => ({ ...d, typed: Object.fromEntries(LINES.filter((l) => values(d)[l] !== v[l]).map((l) => [l, text(l)])) as Typed })))
  }

  const gear = row.exercise?.equipment
  const number = (l: Line) => (ask[l] ? (
    <SetLine
      key={`${l}:${each ? shown.set.key : 'all'}`}
      line={l}
      value={textOf(l, storedFor(shown.set)[l], shown.typed, unit)}
      onChange={(next) => write(l, next)}
      unit={unit}
      equipment={gear}
      locked={(l === 'weight' || l === 'distance') && !known}
      typing={typing === l}
      onTypingChange={on(l)}
    />
  ) : null)
  const lines = [number('weight'), number('distance')]
  const counts = [number('reps'), number('duration')]
  const spoken = (d: Draft) => {
    const v = values(d)
    return formatSet({ ...v, weight: known ? v.weight : 0 }, { unit: weightShort(unit), t: t as never })
  }
  const setsRule = numberRule('sets')
  const restRule = numberRule('rest')
  const typingSets = on('sets')
  const typingRest = on('rest')
  const typingThere = (line: 'sets' | 'rest') => typing === line
  const atSets = typingThere('sets')
  const atRest = typingThere('rest')
  const barWeight = parseFloat(textOf('weight', storedFor(shown.set).weight, shown.typed, unit)) || 0
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const name = row.exercise?.name ?? t('workouts.form.exerciseFallback')

  return (
    <Sheet open={open} onClose={done} haptic="selection" labelledBy={titleId}>
      {!known && (ask.weight || ask.distance) ? <UnitQuestion titleId={titleId} /> : (
        <>
          <SheetHead title={name} titleId={titleId} onClose={typing ? () => setTyping(null) : done} closeLabel={t('common.done')} />
          <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {ask.weight && known && unit && liftKindOf(gear) === 'bar' ? (
              <SheetBar weight={barWeight} unit={unit === 'kg' ? 'kg' : 'lbs'} plates={platesFor(unit === 'kg' ? 'kg' : 'lbs', settings)} />
            ) : null}
            {each ? (
              <View className="px-[22px] pb-1">
                {drafts.map((d, i) => {
                  const on = d.set.key === shown.set.key
                  return (
                    <View key={d.set.key} className={`flex-row items-center rounded-2xl ${on ? 'bg-surface-muted' : ''}`}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        aria-pressed={on}
                        onPress={() => { setAt(i); setTyping(null) }}
                        className={`min-h-11 min-w-0 flex-1 justify-center px-3 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
                      >
                        <AppText variant="bodySemibold">{t('programs.page.setLine', { number: i + 1, what: spoken(d) })}</AppText>
                      </Pressable>
                      {drafts.length > 1 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('programs.page.removeSet', { number: i + 1 })}
                          onPress={() => setDrafts((list) => list.filter((x) => x.set.key !== d.set.key))}
                          className={`h-11 w-11 items-center justify-center active:opacity-60 ${interactive('hover:opacity-70')}`}
                        >
                          <Icon icon={X} size="md" color={colors.txSecondary} />
                        </Pressable>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            ) : null}
            {lines}
            {each ? null : (
              <NumberLine
                rule={setsRule}
                value={String(drafts.length)}
                onChange={(v) => count(Math.round(Number(v) || 1))}
                name={t('programs.page.setsName')}
                unit={t('programs.page.sets')}
                typing={atSets}
                onTypingChange={typingSets}
                size={32}
              />
            )}
            {counts}
            {restOn && row.superset_group == null ? (
              <NumberLine
                rule={restRule}
                value={rest}
                onChange={setRest}
                name={t('workouts.page.restName')}
                unit={t('workouts.page.restName')}
                typing={atRest}
                onTypingChange={typingRest}
                size={32}
              />
            ) : null}
            {typing ? null : (
              <View className="gap-2 px-[22px] pt-3">
                {!restOn ? <AppText variant="caption">{t('common.rest.timerOff')}</AppText> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (each) oneTarget()
                    setEach(!each)
                  }}
                  className={`min-h-11 flex-row items-center justify-center gap-2 active:opacity-60 ${interactive('hover:opacity-70')}`}
                >
                  <Icon icon={List} size="md" color={colors.teal} />
                  <AppText variant="bodySemibold" style={{ color: colors.teal }}>{t(each ? 'programs.page.oneTarget' : 'programs.page.each')}</AppText>
                </Pressable>
                <View className="flex-row flex-wrap items-center gap-2">
                  {each ? <SheetPill label={t('programs.page.addSet')} onPress={() => { count(drafts.length + 1); setAt(drafts.length) }} /> : null}
                  {superset ? <SheetPill label={superset.label} onPress={then(superset.press)} /> : null}
                  <SheetPill label={t('programs.page.swap')} onPress={then(onSwap)} />
                  <SheetPill label={t('programs.page.note')} onPress={then(onNote)} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('programs.page.remove', { name })}
                    onPress={() => { onRemove(); onClose() }}
                    className={`ml-auto h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}
                  >
                    <Icon icon={Trash2} size="lg" color={danger} />
                  </Pressable>
                </View>
              </View>
            )}
          </ScrollView>
        </>
      )}
    </Sheet>
  )
}
