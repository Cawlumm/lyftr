// Keeps the phone's reminders as the plan says: planned anew at app start, on coming back and on
// leaving, after a goal session or a change to one, and taken off on sign-out.
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { router, usePathname, type Href } from 'expo-router'
import { create } from 'zustand'
import { dateToDay, i18n, todayStr, useTranslation, type Translate } from '@lyftr/shared'
import { editQueues, useServerStore, useWorkoutSession } from '../../lib/lyftr'
import { GOAL_REMINDERS } from '../../lib/goalsStorage'
import { phoneNotifications } from '../../lib/notifications'
import { usePendingUploads } from '../../lib/pendingUploads'
import { useAccess } from '../../shop'
import { useGoalsShown } from './shown'
import { moveOfKept, othersOf, queuedWorkout, readWorkouts } from './data'
import { planReminders, type Planned } from './reminder'
import { loadGoals, useGoalStore } from './store'

const IDS: Record<Planned['kind'], string> = GOAL_REMINDERS

export const reminderChannel = (t: Translate) => ({ id: 'goal-reminder', name: t('goals.remind.label') })

/** What the phone holds now, for the climb and the try page. */
export const useReminderPlan = create<{ planned: Planned[] }>(() => ({ planned: [] }))

export const clockNow = (now = new Date()) => ({ day: dateToDay(now), time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` })

export interface Asked {
  signedIn: boolean
  pro: boolean | null
  t: Translate
  /** Workouts waiting to upload. */
  pending: ReturnType<typeof usePendingUploads>
  /** The start of the workout under way. */
  sessionAt?: string
}

/** Takes both reminders off and sets what the plan says now. */
export async function setReminders({ signedIn, pro, t, pending, sessionAt }: Asked): Promise<void> {
  if (!phoneNotifications.supported()) return
  let planned: Planned[] = []
  let goal = useGoalStore.getState().current
  if (signedIn) {
    await loadGoals()
    const kept = useGoalStore.getState()
    goal = kept.current
    const state = goal ? kept.states[goal] : undefined
    const server = useServerStore.getState().serverUrl
    if (kept.remind && state && await phoneNotifications.permission() === 'granted') {
      planned = planReminders({
        state, workouts: [...kept.seen, ...pending.filter((e) => e.server_url === server).map(queuedWorkout)],
        moveOf: moveOfKept(kept.exercises), others: othersOf(kept.states, state.goal),
        on: true, time: kept.remindAt, now: clockNow(), since: kept.remindSince ?? { day: todayStr(), time: '00:00' },
        running: !!sessionAt && !!kept.running && Date.parse(sessionAt) === Date.parse(kept.running.started_at), pro,
      })
    }
  }
  for (const id of Object.values(IDS)) await phoneNotifications.cancel(id)
  for (const one of planned) {
    await phoneNotifications.schedule({
      id: IDS[one.kind], day: one.day, time: one.time, channel: reminderChannel(t),
      title: one.kind === 'due' ? t(`goals.remind.due.${goal!}`, { min: one.minutes }) : t('goals.remind.again'),
    })
  }
  useReminderPlan.setState({ planned })
}

let line: Promise<void> = Promise.resolve()
let waiting: Asked | null = null

/** One at a time, and only the newest of those that came while one ran. */
export function replan(asked: Asked): Promise<void> {
  const first = waiting === null
  waiting = asked
  if (first) {
    line = line.then(() => {
      const next = waiting!
      waiting = null
      // A phone that will not take it now is asked again at the next change.
      return setReminders(next).catch(() => {})
    })
  }
  return line
}

/** Mounted once, above every screen. `signedIn` is undefined until the app knows. */
export function useReminders(isSignedIn: boolean | undefined, canOpen: boolean): void {
  const { t } = useTranslation()
  const { pro } = useAccess()
  const shown = useGoalsShown()
  // Where Pro is not offered there is nothing to be reminded of: as if signed out.
  const signedIn = isSignedIn === undefined ? undefined : isSignedIn && shown
  const pending = usePendingUploads()
  const sessionAt = useWorkoutSession((s) => s.session?.started_at)
  const asked = useRef<Asked | null>(null)
  asked.current = signedIn === undefined ? null : { signedIn, pro, t, pending, sessionAt }
  const again = useRef(() => { if (asked.current) void replan(asked.current) }).current

  useEffect(again, [again, signedIn, pro, i18n.language, pending, sessionAt])
  useEffect(() => useGoalStore.subscribe(again), [again])

  // A workout edited or deleted goes through the edit queues (lib/lyftr drops a deleted one's there),
  // wherever it was done from: read again at once, so the reminder is never for what is gone.
  useEffect(() => {
    if (!signedIn) return
    let soon: ReturnType<typeof setTimeout> | undefined
    const stop = editQueues.subscribe(() => {
      clearTimeout(soon)
      // Typing changes a workout letter by letter: one read when it has settled.
      soon = setTimeout(() => { if (useGoalStore.getState().current) void readWorkouts() }, 1000)
    })
    return () => { clearTimeout(soon); stop() }
  }, [signedIn])

  // A workout saved from the past or finished is seen on leaving its page, or else on leaving the app.
  const path = usePathname()
  const before = useRef(path)
  useEffect(() => {
    const left = before.current.includes('workout') && !path.includes('workout')
    before.current = path
    if (left && signedIn && useGoalStore.getState().current) void readWorkouts()
  }, [path, signedIn])
  useEffect(() => {
    if (!signedIn) return
    const read = () => { void loadGoals().then(() => { if (useGoalStore.getState().current) void readWorkouts() }) }
    read()
    // Coming back also picks up a new time zone, and a permission changed in the phone's settings.
    const sub = AppState.addEventListener('change', (state) => { again(); if (state !== 'inactive') read() })
    return () => sub.remove()
  }, [signedIn, again])

  // Only for someone with a goal: for anyone else the notification library is not listened to.
  const hasGoals = useGoalStore((s) => Object.keys(s.states).length > 0)
  useEffect(() => {
    if (!canOpen || !signedIn || !hasGoals || !phoneNotifications.supported()) return
    return phoneNotifications.onTapped((id) => {
      if (Object.values(IDS).includes(id)) router.navigate('/goal' as Href)
    })
  }, [canOpen, signedIn, hasGoals])
}
