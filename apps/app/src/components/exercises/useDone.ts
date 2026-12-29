import { useCallback, useEffect, useMemo } from 'react'
import { formatSet, platesFor, trackingTypeOf, workoutDay, useTranslation, type Exercise } from '@lyftr/shared'
import { useBests, useSettingsStore } from '../../lib/lyftr'
import { useLastTimes } from '../../lib/useLastTime'
import { useDisplayUnit, useDistanceUnit } from '../../lib/useUnitKnown'
import { setSpoken, setValue } from '../progress/words'
import type { Done } from './ExerciseRow'
import type { Plates } from './LiftThing'
import { pastDay } from './words'

/** The account's unit and plates, as drawings and numbers need them. */
export function usePlates(): Plates {
  const unit = useDisplayUnit()
  const settings = useSettingsStore((s) => s.settings)
  const fetch = useSettingsStore((s) => s.fetch)
  useEffect(() => { fetch() }, [fetch])
  return useMemo(() => ({ unit, set: platesFor(unit || 'lbs', settings), settings }), [unit, settings])
}

/**
 * For each exercise, its best set and that set's day, from what the phone already holds: the bests,
 * and for a timed or cardio one the last time. Nothing waits for it.
 */
export function useDone(): (exercise: Exercise) => Done | undefined {
  const { t } = useTranslation()
  const unit = useDisplayUnit()
  const distanceUnit = useDistanceUnit()
  const bests = useBests((s) => s.bests)
  const sync = useBests((s) => s.sync)
  const last = useLastTimes()
  useEffect(() => { void sync() }, [sync])
  const byId = useMemo(() => new Map((bests ?? []).map((b) => [b.exercise_id, b])), [bests])
  const cache = useMemo(() => new Map<number, Done | undefined>(), [byId, last, unit, distanceUnit, t])
  return useCallback((exercise: Exercise) => {
    if (cache.has(exercise.id)) return cache.get(exercise.id)
    const b = byId.get(exercise.id)
    let done: Done | undefined
    const type = trackingTypeOf(exercise)
    if (b?.best_set && (type === 'weight_reps' || type === 'reps')) {
      const set = b.best_set
      done = { value: setValue(set, b.bodyweight, unit, t), spoken: setSpoken(set, unit, t), day: pastDay(set.day, t, true), lift: { best: set, of: b } }
    } else {
      const time = last[exercise.id]
      const set = time?.sets?.[0]
      if (time && set) {
        const value = formatSet(set, { unit, distanceUnit, t })
        done = { value, spoken: value, day: pastDay(workoutDay(time), t) }
      }
    }
    cache.set(exercise.id, done)
    return done
  }, [cache, byId, last, unit, distanceUnit, t])
}
