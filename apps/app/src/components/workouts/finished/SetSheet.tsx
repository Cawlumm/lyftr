import { useId, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { shortExerciseName,
  formatRpe, liftKindOf, platesFor, semanticInk, trackingTypeOf, useTranslation,
  type EditExercise, type EditSet, type SetPatch,
} from '@lyftr/shared'
import { AppText, Sheet, SheetHead } from '../../ui'
import { Icon } from '../../ui/Icon'
import { Trash2 } from '../../ui/icons'
import { interactive } from '../../ui/interaction'
import { SheetBar } from '../../ui/SheetBar'
import { SheetPill } from '../../ui/SheetPill'
import { UnitQuestion } from '../../settings/UnitQuestion'
import { RpeChips } from '../RpeChips'
import { asked, LINES, SetLine, storedOf, textOf, type Stored, type Typed } from '../setLines'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../../ui/Pad'
import { useKept } from './useKept'
import { useSettingsStore } from '../../../lib/lyftr'
import { useUnitKnown } from '../../../lib/useUnitKnown'
import { useTheme } from '../../../theme/useTheme'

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

  const stored: Stored = { weight: set.weight, reps: set.reps, duration: set.duration ?? 0, distance: set.distance ?? 0 }
  const ask = asked(type, [stored])
  const [typed, setTyped] = useState<Typed>({})
  const [warmup, setWarmup] = useState(!!set.is_warmup)
  const [rpe, setRpe] = useState(set.rpe || 0)
  const [effort, setEffort] = useState(false)
  const pad = usePad(LINES)
  const typing = useFoot(pad).away

  const patch = (): SetPatch => {
    const out: SetPatch = {}
    for (const l of LINES) {
      const value = storedOf(l, stored[l], typed)
      if (value !== stored[l]) out[l] = value
    }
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

  const gear = exercise.exercise?.equipment
  const lines = LINES.filter((l) => ask[l]).map((l) => (
    <SetLine
      key={l}
      line={l}
      value={textOf(l, stored[l], typed, unit)}
      onChange={(text) => setTyped((v) => ({ ...v, [l]: { text, unit } }))}
      unit={unit}
      equipment={gear}
      locked={(l === 'weight' || l === 'distance') && !known}
      pad={pad}
    />
  ))
  const barWeight = parseFloat(textOf('weight', stored.weight, typed, unit)) || 0
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const head = t(set.is_warmup ? 'workouts.set.warmupNumbered' : 'workouts.set.numbered', { number: target.number })

  return (
    <Sheet open={open} onClose={orAway(pad, done)} haptic="selection" labelledBy={titleId}>
      {!known && (ask.weight || ask.distance) ? <UnitQuestion titleId={titleId} /> : (
        <>
          <SheetHead
            title={head}
            sub={shortExerciseName(exercise.exercise?.name ?? '')}
            titleId={titleId}
            onClose={typing ? undefined : done}
            closeLabel={t('common.done')}
          />
          <PadScroll pad={pad} style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {ask.weight && known && liftKindOf(exercise.exercise?.equipment) === 'bar' && unit ? (
              <SheetBar weight={barWeight} unit={unit === 'kg' ? 'kg' : 'lbs'} plates={platesFor(unit === 'kg' ? 'kg' : 'lbs', settings)} />
            ) : null}
            {lines}
            {typing ? null : (
              <View className="gap-3 px-[22px] pt-3">
                <View className="flex-row flex-wrap items-center gap-2">
                  <SheetPill label={t('workouts.page.addSet')} onPress={add} />
                  <SheetPill label={t('workouts.page.warmup')} selected={warmup} onPress={() => setWarmup((w) => !w)} />
                  <SheetPill label={rpe ? t('workouts.set.rpeValue', { value: formatRpe(rpe) }) : t('gym.menu.effort')} onPress={() => setEffort((e) => !e)} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('workouts.page.removeSet', { number: target.number })}
                    onPress={() => { onRemove(); onClose() }}
                    className={`ml-auto h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}
                  >
                    <Icon icon={Trash2} size="lg" color={danger} />
                  </Pressable>
                </View>
                {effort ? (
                  <View className="gap-1">
                    <AppText variant="caption" color="secondary">{t('workouts.set.rpeHint')}</AppText>
                    <RpeChips value={rpe || undefined} onChange={(v) => setRpe(v ?? 0)} />
                  </View>
                ) : null}
              </View>
            )}
          </PadScroll>
          <PadFoot pad={pad} onPress={done} onlyTyping />
        </>
      )}
    </Sheet>
  )
}
