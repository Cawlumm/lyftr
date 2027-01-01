// The program page's part: "Change this week", an easier start after two weeks away, and while a change
// holds, its workouts and Undo.
import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { router, type Href } from 'expo-router'
import {
  dayLabel, plannedLifts, activeSessionExercisesForDay, todayStr, useTranslation, weekStartOf, type Program, type ProgramDay,
} from '@lyftr/shared'
import { numbered } from '@lyftr/shared/src/pro/weekDoc'
import { awayNow, leftThisWeek, mostFewer, type ShownDay } from '@lyftr/shared/src/pro/week'
import { ActionSheet, AppText, Card } from '../ui'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { startProgramDay } from '../../lib/startProgramDay'
import { startDay } from '../../lib/daySize'
import { haptic } from '../../lib/haptics'
import { useFree } from '../../shop/free'
import { loadTrySettings } from '../../shop/trySettings'
import { useFitShown } from './shown'
import { TextLink } from '../train/TextLink'
import { ChangedRows } from './ChangedRows'
import { changedFor, previewOf, readFit, readWeek, useGear, useLifted, useQueued, useRoundsOf } from './data'
import { KINDS, type Kind } from './kinds'
import { agreeWeek, leaveOffer, pastFree, undoWeek, useFitKept } from './store'

export interface ProgramWeek {
  card: ReactNode
  /** The main button for the day shown: undefined leaves the page's own, null hides it. */
  start: (day: ProgramDay | undefined) => { title: string; onPress: () => void } | null | undefined
  /** The day shown as this week has it: what the page shows in place of the plan's own exercises. */
  day: (day: ProgramDay | undefined) => { name: string; content: ReactNode } | null
  /** The page's program with covered days marked done. */
  mark: <P extends Program>(program: P) => P
}

export function useProgramWeek(program: Program | null): ProgramWeek {
  const { t } = useTranslation()
  const id = program?.id ?? 0
  const gear = useGear()
  const queued = useQueued()
  const kept = useFitKept()
  const settings = useSettingsStore((s) => s.settings)
  const on = useFitShown()
  const free = useFree()
  const running = useWorkoutSession((s) => s.session !== null)
  const allRounds = useRoundsOf(on && id ? [id] : [])
  const rounds = allRounds[id]
  const lifted = useLifted(on && program ? [program] : [], kept, allRounds, queued, gear, t)
  const [menu, setMenu] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { void loadTrySettings() }, [])

  const today = todayStr()
  const mark: ProgramWeek['mark'] = (p) => (on ? readWeek(p, kept, rounds, queued, gear, t).marked : p)
  const read = on && program ? readWeek(program, kept, rounds, queued, gear, t, lifted) : null
  const week = read?.week ?? null
  const trained = read?.trained ?? []
  const left = program ? leftThisWeek({ program, trained, perWeek: settings.days_per_week, today }) : 0

  const change = (what: () => Promise<void>) => {
    haptic.select()
    setFailed(false)
    what().catch(() => setFailed(true))
  }
  const undo = () => change(() => undoWeek(id))

  // Offered once a break, and only to somebody who can take it: it is no place to sell Pro.
  const away = program && (!week || week.change.hold) && !running ? awayNow(program, trained, today) : null
  const last = [...trained].sort().pop()
  const mayUse = !pastFree(kept.weeks, today, free)
  const offer = away && last && kept.left[id] !== last && mayUse ? (
    <View className="mt-2">
      <AppText variant="body" color="secondary">{t('fit.offer')}</AppText>
      <View className="-ml-2 flex-row flex-wrap items-center gap-x-4">
        <TextLink title={t('fit.offerTake')} onPress={() => change(async () => agreeWeek(id, previewOf(await readFit(id, gear, false), {}, kept, queued, gear, settings, t)))} />
        <TextLink title={t('fit.offerLeave')} onPress={() => { haptic.select(); leaveOffer(id, last) }} />
      </View>
    </View>
  ) : null

  const go = (kind: Kind) => router.push(`/fit?program=${id}&kind=${kind}` as Href)
  const startWeek = (day: ShownDay) => {
    if (running) { router.navigate('/workouts/active'); return }
    haptic.commit()
    startProgramDay(week!.program, day)
    router.navigate('/workouts/active')
  }

  const plan = program?.days ?? []
  const nameOf = (day: ShownDay) => dayLabel(day, plan.findIndex((d) => d.id === day.id))

  // Of the workouts still to do, the ones this week has room for; the change holds for any after them too.
  const monday = weekStartOf(today)
  const room = week?.change.week_days != null
    ? week.change.week_days - new Set(trained.filter((d) => d >= monday && d <= today)).size : left
  const now = week?.left.filter((d, i) => d.once || i < room) ?? []
  const changed = week ? (
    <Card className="mt-3">
      <AppText variant="heading" headingLevel={2}>{t('fit.changed')}</AppText>
      <AppText variant="caption" color="secondary">{t(week.change.back && !week.change.back.lifts && !week.change.stays ? 'fit.easier' : 'fit.planStays')}</AppText>
      {[...week.done, ...now].map((day) => {
        const done = week.done.includes(day)
        const lifts = plannedLifts(activeSessionExercisesForDay(day))
        return (
          <View key={day.id} accessible className="mt-3">
            <AppText variant="bodySemibold">{nameOf(day)}</AppText>
            {!done && !day.met ? <AppText variant="caption" color="secondary">{t('fit.notMet')}</AppText> : null}
            <AppText variant="caption" color="secondary">
              {done ? t('fit.done') : [t('common.count.exercises', { count: lifts.length }), t('common.count.sets', { count: lifts.reduce((n, l) => n + l.sets, 0) })].join(' · ')}
            </AppText>
          </View>
        )
      })}
      <View className="-ml-2 mt-2 flex-row flex-wrap items-center justify-between gap-x-4">
        <TextLink title={t('fit.changeAgain')} onPress={() => setMenu(true)} />
        <TextLink title={t('fit.undo')} label={t('fit.undoWeek')} onPress={undo} />
      </View>
    </Card>
  ) : (
    <View className="-ml-2 mt-1 flex-row">
      <TextLink title={t('fit.change')} onPress={() => setMenu(true)} />
    </View>
  )

  const offered = KINDS.filter((k) => (k === 'days' ? mostFewer(left, today) > 0 : k === 'back' ? !!away : true))

  return {
    mark,
    card: on && program && (week || plan.some((d) => !d.is_rest_day && (d.exercises ?? []).length > 0)) ? (
      <>
        {offer}
        {changed}
        {failed ? <AppText variant="caption" color="secondary" accessibilityRole="alert">{t('fit.notSaved')}</AppText> : null}
        <ActionSheet
          open={menu}
          title={t('fit.change')}
          onClose={() => setMenu(false)}
          actions={offered.map((k) => ({ label: t(`fit.kinds.${k}`), onPress: () => go(k) }))}
        />
      </>
    ) : null,
    start: (day) => {
      const now = changedFor(week, day)
      if (!now) return undefined
      const { day: stand, done } = now
      return stand && !done ? { title: startDay(t, nameOf(stand)), onPress: () => startWeek(stand) } : null
    },
    day: (day) => {
      const now = changedFor(week, day)
      if (!now) return null
      return {
        name: now.day ? nameOf(now.day) : dayLabel(day!, plan.findIndex((d) => d.id === day!.id)),
        content: now.day ? (
          <>
            {now.done ? <AppText variant="body" color="secondary">{t('fit.done')}</AppText> : null}
            <ChangedRows day={now.day} plan={numbered(program!).days ?? []} />
          </>
        ) : <AppText variant="body" color="secondary">{t('fit.nothingDone')}</AppText>,
      }
    },
  }
}
