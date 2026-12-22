import { useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import {
  displayToMeters, displayWeight, distanceUnitLabel, formatSet, liftKindOf, metersToDisplay, platesFor, resolveWeightLbs,
  semanticInk, setInputs, trackingTypeOf, useTranslation, uuidV4, weightShort,
  type EditRow, type EditTarget, type RowPatch,
} from '@lyftr/shared'
import { AppText, Sheet, SheetHead } from '../ui'
import { Icon } from '../ui/Icon'
import { List, Trash2, X } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { NumberLine } from '../ui/NumberLine'
import { numberRule, type NumberRule } from '../ui/numberLine'
import { SheetBar } from '../ui/SheetBar'
import { SheetPill } from '../ui/SheetPill'
import { UnitQuestion } from '../settings/UnitQuestion'
import { useKept } from '../workouts/finished/useKept'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'

const TIME_RULE: NumberRule = { step: 5, min: 0, max: 86400, mode: 'clock' }
const DISTANCE_RULE: NumberRule = { step: 0.1, min: 0, max: 620, mode: 'decimal' }
type Line = 'weight' | 'reps' | 'duration' | 'distance'
type Draft = { set: EditTarget } & Record<Line, string>
const LINES: readonly Line[] = ['weight', 'reps', 'duration', 'distance']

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
  const has = setInputs(trackingTypeOf(row.exercise))

  const draft = (set: EditTarget): Draft => ({
    set,
    weight: String(displayWeight(set.target_weight, unit)),
    reps: String(set.target_reps),
    duration: String(set.target_duration ?? 0),
    distance: String(Math.round(metersToDisplay(set.target_distance ?? 0, unit) * 100) / 100),
  })
  // What each line starts as; one left alone is not sent, so nothing is re-rounded.
  const [start] = useState(() => ({ drafts: row.sets.map(draft), unit, rest: String(row.rest_seconds ?? 0) }))
  const [drafts, setDrafts] = useState(start.drafts)
  const [rest, setRest] = useState(start.rest)
  const same = (list: Draft[]) => list.every((d) => LINES.every((l) => d[l] === list[0][l]))
  const [each, setEach] = useState(() => !same(start.drafts))
  const [at, setAt] = useState(0)
  const [typing, setTyping] = useState<Line | 'sets' | 'rest' | null>(null)
  const shown = drafts[Math.min(at, drafts.length - 1)]

  const sets = (): EditTarget[] => drafts.map((d) => {
    const was = draft(d.set)
    const out = { ...d.set }
    // A unit corrected under the sheet makes what was typed another weight: keep the stored one.
    if (known && start.unit === unit) {
      if (has.weight && d.weight !== was.weight) out.target_weight = resolveWeightLbs(d.weight || '0', d.set.target_weight, unit)
      if (has.distance && d.distance !== was.distance) out.target_distance = displayToMeters(parseFloat(d.distance) || 0, unit)
    }
    if (has.reps && d.reps !== was.reps) out.target_reps = Math.round(Number(d.reps) || 0)
    if (has.duration && d.duration !== was.duration) out.target_duration = Math.round(Number(d.duration) || 0)
    return out
  })
  const patch = (): RowPatch => {
    const next = sets()
    const changed = next.length !== row.sets.length || next.some((s, i) => s.key !== row.sets[i].key
      || s.target_reps !== row.sets[i].target_reps || s.target_weight !== row.sets[i].target_weight
      || s.target_duration !== row.sets[i].target_duration || s.target_distance !== row.sets[i].target_distance)
    return {
      ...(changed ? { sets: next } : {}),
      ...(rest !== start.rest ? { rest_seconds: Math.round(Number(rest) || 0) } : {}),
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
    return { ...from, set: { ...targets, key } }
  }
  const count = (n: number) => setDrafts((list) => (n <= list.length ? list.slice(0, Math.max(1, n)) : [...list, ...Array.from({ length: n - list.length }, () => fresh(list[list.length - 1]))]))
  const write = (line: Line, value: string) => setDrafts((list) => list.map((d, i) => (!each || i === Math.min(at, list.length - 1) ? { ...d, [line]: value } : d)))

  const number = (line: Line, rule: NumberRule, name: string, label: string, locked: boolean) => (
    <NumberLine
      key={`${line}:${each ? shown.set.key : 'all'}`}
      rule={rule}
      value={shown[line]}
      onChange={(next) => write(line, next)}
      name={name}
      unit={label}
      locked={locked}
      typing={typing === line}
      onTypingChange={(on) => setTyping(on ? line : null)}
      size={line === 'weight' || line === 'distance' ? 54 : 32}
    />
  )
  const gear = row.exercise?.equipment
  const lines = [
    has.weight ? number('weight', numberRule('weight', { unit, equipment: gear }), t('common.weightName'), weightShort(unit), !known) : null,
    has.distance ? number('distance', { ...DISTANCE_RULE, max: unit === 'kg' ? 1000 : DISTANCE_RULE.max }, t('workouts.page.distanceName'), distanceUnitLabel(unit), !known) : null,
  ]
  const counts = [
    has.reps ? number('reps', numberRule('reps'), t('workouts.page.repsName'), t('workouts.page.reps'), false) : null,
    has.duration ? number('duration', TIME_RULE, t('workouts.page.timeName'), t('workouts.page.time'), false) : null,
  ]
  const spoken = (d: Draft) => formatSet(
    { reps: Number(d.reps), weight: known ? resolveWeightLbs(d.weight || '0', d.set.target_weight, unit) : 0, duration: Number(d.duration), distance: displayToMeters(parseFloat(d.distance) || 0, unit) },
    { unit: weightShort(unit), t: t as never },
  )
  const setsRule = numberRule('sets')
  const restRule = numberRule('rest')
  const typingSets = (on: boolean) => setTyping(on ? 'sets' : null)
  const typingRest = (on: boolean) => setTyping(on ? 'rest' : null)
  const typingThere = (line: 'sets' | 'rest') => typing === line
  const atSets = typingThere('sets')
  const atRest = typingThere('rest')
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const name = row.exercise?.name ?? t('workouts.form.exerciseFallback')

  return (
    <Sheet open={open} onClose={done} haptic="selection" labelledBy={titleId}>
      {!known && (has.weight || has.distance) ? <UnitQuestion titleId={titleId} /> : (
        <>
          <SheetHead title={name} titleId={titleId} onClose={typing ? () => setTyping(null) : done} closeLabel={t('common.done')} />
          <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {has.weight && known && unit && liftKindOf(gear) === 'bar' ? (
              <SheetBar weight={parseFloat(shown.weight) || 0} unit={unit === 'kg' ? 'kg' : 'lbs'} plates={platesFor(unit === 'kg' ? 'kg' : 'lbs', settings)} />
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
                    // Back to one target: every set takes the one being looked at.
                    if (each) setDrafts((list) => list.map((d) => ({ ...d, weight: shown.weight, reps: shown.reps, duration: shown.duration, distance: shown.distance })))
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
