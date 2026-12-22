import { useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import {
  displayToMeters, displayWeight, distanceUnitLabel, formatRpe, liftKindOf, maxWeight, metersToDisplay, platesFor,
  resolveWeightLbs, semanticInk, setInputs, trackingTypeOf, useTranslation, weightShort,
  type EditExercise, type EditSet, type SetPatch,
} from '@lyftr/shared'
import { Sheet, SheetHead } from '../../ui'
import { Icon } from '../../ui/Icon'
import { Trash2 } from '../../ui/icons'
import { interactive } from '../../ui/interaction'
import { NumberLine } from '../../ui/NumberLine'
import { numberRule, type NumberRule } from '../../ui/numberLine'
import { SheetBar } from '../../ui/SheetBar'
import { SheetPill } from '../../ui/SheetPill'
import { UnitQuestion } from '../../settings/UnitQuestion'
import { RpeChips } from '../RpeChips'
import { useKept } from './useKept'
import { useSettingsStore } from '../../../lib/lyftr'
import { useUnitKnown } from '../../../lib/useUnitKnown'
import { useTheme } from '../../../theme/useTheme'

const TIME_RULE: NumberRule = { step: 5, min: 0, max: 86400, mode: 'clock' }
const DISTANCE_RULE: NumberRule = { step: 0.1, min: 0, max: 620, mode: 'decimal' }
type Line = 'weight' | 'reps' | 'duration' | 'distance'

export interface SetTarget {
  exercise: EditExercise
  set: EditSet
  number: number
}

interface Props {
  target: SetTarget | null
  onClose: () => void
  /** Only what was changed; nothing when nothing was. */
  onChange: (patch: SetPatch) => void
  /** A copy of the set as it now reads, placed after it. */
  onAdd: (values: SetPatch) => void
  onRemove: () => void
}

/** One set of a finished workout. It is saved as the sheet closes. */
export function SetSheet({ target, ...rest }: Props) {
  const [kept, opening] = useKept(target)
  return kept ? <SetForm key={opening} open={!!target} target={kept} {...rest} /> : null
}

function SetForm({ open, target, onClose, onChange, onAdd, onRemove }: Omit<Props, 'target'> & { open: boolean; target: SetTarget }) {
  const { t } = useTranslation()
  const titleId = useId()
  const settings = useSettingsStore((s) => s.settings)
  const unit = settings.weight_unit
  const known = useUnitKnown()
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const { exercise, set } = target
  const type = trackingTypeOf(exercise.exercise)
  const has = setInputs(type)

  // What each line starts as; one left alone is not sent, so nothing is re-rounded.
  const [start] = useState(() => ({
    weight: String(displayWeight(set.weight, unit)),
    reps: String(set.reps),
    duration: String(set.duration ?? 0),
    distance: String(Math.round(metersToDisplay(set.distance ?? 0, unit) * 100) / 100),
    unit,
  }))
  const [text, setText] = useState<Record<Line, string>>(start)
  const [warmup, setWarmup] = useState(!!set.is_warmup)
  const [rpe, setRpe] = useState(set.rpe || 0)
  const [effort, setEffort] = useState(false)
  const [typing, setTyping] = useState<Line | null>(null)

  const patch = (): SetPatch => {
    const out: SetPatch = {}
    // A unit corrected under the sheet makes what was typed another weight: keep the stored one.
    if (known && start.unit === unit) {
      if (has.weight && text.weight !== start.weight) out.weight = resolveWeightLbs(text.weight || '0', set.weight, unit)
      if (has.distance && text.distance !== start.distance) out.distance = displayToMeters(parseFloat(text.distance) || 0, unit)
    }
    if (has.reps && text.reps !== start.reps) out.reps = Math.round(Number(text.reps) || 0)
    if (has.duration && text.duration !== start.duration) out.duration = Math.round(Number(text.duration) || 0)
    if (warmup !== !!set.is_warmup) out.is_warmup = warmup
    if (rpe !== (set.rpe || 0)) out.rpe = rpe
    return out
  }
  const done = () => {
    const changed = patch()
    if (Object.keys(changed).length) onChange(changed)
    onClose()
  }
  const add = () => {
    const changed = patch()
    if (Object.keys(changed).length) onChange(changed)
    onAdd({ reps: set.reps, weight: set.weight, duration: set.duration ?? 0, distance: set.distance ?? 0, rpe: 0, ...changed, is_warmup: warmup })
    onClose()
  }

  const line = (key: Line, rule: NumberRule, name: string, label: string, locked: boolean) => (
    <NumberLine
      key={key}
      rule={rule}
      value={text[key]}
      onChange={(next) => setText((v) => ({ ...v, [key]: next }))}
      name={name}
      unit={label}
      locked={locked}
      typing={typing === key}
      onTypingChange={(on) => setTyping(on ? key : null)}
      size={key === 'weight' || key === 'distance' ? 54 : 32}
    />
  )
  const gear = exercise.exercise?.equipment
  const lines = [
    has.weight ? line('weight', numberRule('weight', { unit, equipment: gear }), t('common.weightName'), weightShort(unit), !known) : null,
    has.distance ? line('distance', { ...DISTANCE_RULE, max: unit === 'kg' ? 1000 : DISTANCE_RULE.max }, t('workouts.page.distanceName'), distanceUnitLabel(unit), !known) : null,
    has.reps ? line('reps', numberRule('reps'), t('workouts.page.repsName'), t('workouts.page.reps'), false) : null,
    has.duration ? line('duration', TIME_RULE, t('workouts.page.timeName'), t('workouts.page.time'), false) : null,
  ]
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const head = t(set.is_warmup ? 'workouts.set.warmupNumbered' : 'workouts.set.numbered', { number: target.number })

  return (
    <Sheet open={open} onClose={done} haptic="selection" labelledBy={titleId}>
      {!known && (has.weight || has.distance) ? <UnitQuestion titleId={titleId} /> : (
        <>
          <SheetHead
            title={head}
            sub={exercise.exercise?.name}
            titleId={titleId}
            onClose={typing ? () => setTyping(null) : done}
            closeLabel={t('common.done')}
          />
          <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {has.weight && known && liftKindOf(exercise.exercise?.equipment) === 'bar' && unit ? (
              <SheetBar weight={parseFloat(text.weight) || 0} unit={unit === 'kg' ? 'kg' : 'lbs'} plates={platesFor(unit === 'kg' ? 'kg' : 'lbs', settings)} />
            ) : null}
            {lines}
            {typing ? null : (
              <View className="gap-3 px-[22px] pt-3">
                <View className="flex-row flex-wrap items-center gap-2">
                  <SheetPill label={t('workouts.page.addSet')} onPress={add} />
                  <SheetPill label={t('workouts.page.warmup')} selected={warmup} onPress={() => setWarmup((w) => !w)} />
                  <SheetPill label={rpe ? t('workouts.set.rpeValue', { value: formatRpe(rpe) }) : t('workouts.page.effort')} onPress={() => setEffort((e) => !e)} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('workouts.page.removeSet', { number: target.number })}
                    onPress={() => { onRemove(); onClose() }}
                    className={`ml-auto h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}
                  >
                    <Icon icon={Trash2} size="lg" color={danger} />
                  </Pressable>
                </View>
                {effort ? <RpeChips value={rpe || undefined} onChange={(v) => setRpe(v ?? 0)} /> : null}
              </View>
            )}
          </ScrollView>
        </>
      )}
    </Sheet>
  )
}
