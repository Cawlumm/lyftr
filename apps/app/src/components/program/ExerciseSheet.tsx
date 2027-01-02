import { useEffect, useId, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { shortExerciseName,
  formatSet, liftKindOf, platesFor, semanticInk, setsDelta, trackingTypeOf, useTranslation, uuidV4, weightShort,
  type EditRow, type EditTarget, type RowPatch, type SetsDelta,
} from '@lyftr/shared'
import { AppText, Sheet, SheetHead } from '../ui'
import { Icon } from '../ui/Icon'
import { List, Trash2, X } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberRule'
import { SheetBar } from '../ui/SheetBar'
import { SheetPill } from '../ui/SheetPill'
import { UnitQuestion } from '../settings/UnitQuestion'
import { asked, LINES, SetLine, storedOf, textOf, type Line, type Stored, type Typed } from '../workouts/setLines'
import { orAway, PadFoot, PadScroll, usePad, usePadState, useFoot } from '../ui/Pad'
import { UnitSwitch } from '../workouts/gym/UnitSwitch'
import { useKept } from '../workouts/finished/useKept'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'

type Draft = { set: EditTarget; typed: Typed }

interface Props {
  row: EditRow | null
  onClose: () => void
  /** Only what was changed, the sets by set. */
  onChange: (patch: RowPatch, sets?: SetsDelta) => void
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
  const pad = usePad(LINES)
  const typing = useFoot(pad).away
  // Each set on its own is typed set after set: the last number of one leads to the first of the next.
  const typed = usePadState(pad, (s) => s.at)
  const more = each && at < drafts.length - 1 && LINES.includes(typed as Line)
  const [first, setOpening] = useState<Line | null>(null)
  useEffect(() => {
    if (!first) return
    pad.open(first)
    setOpening(null)
  }, [first, pad])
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
  // Against the sets the sheet opened on: what arrives from elsewhere while it is up is not a change of ours.
  const [opened] = useState(row.sets)
  const save = () => {
    const changed = setsDelta(opened, sets())
    const patch: RowPatch = rest !== start ? { rest_seconds: Math.round(Number(rest) || 0) } : {}
    if (changed || Object.keys(patch).length) onChange(patch, changed ?? undefined)
  }
  const done = () => { save(); onClose() }
  const nextSet = () => { setAt(at + 1); setOpening(LINES.find((l) => ask[l]) ?? null) }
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
      key={l}
      line={l}
      value={textOf(l, storedFor(shown.set)[l], shown.typed, unit)}
      onChange={(next) => write(l, next)}
      unit={unit}
      equipment={gear}
      locked={(l === 'weight' || l === 'distance') && !known}
      pad={pad}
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
  const barWeight = parseFloat(textOf('weight', storedFor(shown.set).weight, shown.typed, unit)) || 0
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const name = shortExerciseName(row.exercise?.name ?? t('workouts.form.exerciseFallback'))

  return (
    <Sheet open={open} onClose={orAway(pad, done)} haptic="selection" labelledBy={titleId}>
      {!known && (ask.weight || ask.distance) ? <UnitQuestion titleId={titleId} /> : (
        <>
          <SheetHead title={name} titleId={titleId} onClose={typing ? undefined : done} closeLabel={t('common.done')} />
          <PadScroll pad={pad} style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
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
                        onPress={() => { setAt(i); pad.close() }}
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
                pad={pad}
                id="sets"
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
                pad={pad}
                id="rest"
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
                  {ask.weight ? <UnitSwitch onSwitched={() => {}} /> : null}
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
          </PadScroll>
          <PadFoot pad={pad} title={more ? t('programs.page.nextSet', { number: at + 2 }) : undefined} onPress={more ? nextSet : done} onlyTyping />
        </>
      )}
    </Sheet>
  )
}
