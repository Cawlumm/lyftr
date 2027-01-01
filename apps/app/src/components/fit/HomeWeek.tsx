// The programs as this week reads them, for every screen a workout starts from, and Home's line that says so.
import { useEffect, type ReactNode } from 'react'
import { View } from 'react-native'
import { todayStr, useTranslation, type Program } from '@lyftr/shared'
import { activeChange, dated, type KeptWeek } from '@lyftr/shared/src/pro/week'
import { AppText } from '../ui'
import { haptic } from '../../lib/haptics'
import { loadTrySettings } from '../../shop/trySettings'
import { useFitShown } from './shown'
import { TextLink } from '../train/TextLink'
import { readWeek, useGear, useLifted, useQueued, useRoundsOf } from './data'
import { undoWeek, useFitKept } from './store'

export interface WeekPrograms {
  programs: Program[]
  /** Days a week as this week counts them: a changed one may ask for fewer. */
  perWeek: (stored: number | undefined) => number | undefined
}

/** Covered days marked done, kept changes laid over. */
export function useWeekPrograms(programs: Program[]): WeekPrograms & { weeks: Map<number, KeptWeek> } {
  const { t } = useTranslation()
  const gear = useGear()
  const queued = useQueued()
  const kept = useFitKept()
  const on = useFitShown()
  useEffect(() => { void loadTrySettings() }, [])
  const mine = on ? programs.filter((p) => kept.programs[p.id]?.length) : []
  const rounds = useRoundsOf(mine.map((p) => p.id))
  const lifted = useLifted(mine, kept, rounds, queued, gear, t)
  const weeks = new Map<number, KeptWeek>()
  const shown = programs.map((p) => {
    if (!mine.includes(p)) return p
    const { marked, week } = readWeek(p, kept, rounds[p.id], queued, gear, t, lifted)
    if (week) weeks.set(p.id, week)
    return week?.program ?? marked
  })
  const fewer = [...weeks.values()].map((w) => w.change.week_days).find((n) => n)
  return { programs: shown, weeks, perWeek: (stored) => fewer ?? stored }
}

/** Days a week as this week counts them, where only the days trained are at hand. */
export function useWeekDays(trained: readonly string[], stored: number | undefined): number | undefined {
  const kept = useFitKept()
  const on = useFitShown()
  if (!on) return stored
  const today = todayStr()
  const asked = Object.values(kept.programs).map((list) => {
    // A step of a way back has a day for each of the plan's.
    const days = list.map((c) => c.days).sort((a, b) => b.length - a.length)[0] ?? []
    return activeChange(dated(list, trained, today, { days }), today)?.week_days
  })
  return asked.find((n) => n) ?? stored
}

export function useHomeWeek(programs: Program[]): WeekPrograms & { note: ReactNode } {
  const { t } = useTranslation()
  const { weeks, ...read } = useWeekPrograms(programs)
  return {
    ...read,
    note: [...weeks.keys()].map((id) => (
      <View key={id} className="flex-row items-center justify-between gap-3">
        <AppText variant="body" color="secondary" className="min-w-0 flex-1">{t('fit.changed')}</AppText>
        <TextLink title={t('fit.undo')} label={t('fit.undoWeek')} onPress={() => { haptic.select(); void undoWeek(id).catch(() => {}) }} />
      </View>
    )),
  }
}
