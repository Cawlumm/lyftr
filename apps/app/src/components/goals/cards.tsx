// The ways in, drawn: Home's strip and button, Train's row, the exercise page's strip. What each
// shows is decided in entrances.ts.
import { useCallback, useEffect, type ReactNode } from 'react'
import { router, useFocusEffect, type Href } from 'expo-router'
import { formatDay, todayStr, useTranslation, type Exercise } from '@lyftr/shared'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import { haptic } from '../../lib/haptics'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useProShownToday } from '../../lib/proShown'
import { shopAccount, useAccess } from '../../shop'
import { useTrySettings } from '../../shop/trySettings'
import { useGoalData } from './data'
import { climbOf, drawn, exerciseEntrance, hasGoal, homeEntrance, NO_FACTS, offered, priced, stepNow, type HomeEntrance } from './entrances'
import { useWorn } from './gear'
import type { Gear } from './rewards'
import { useGoalsShown } from './shown'
import { lastOf } from './session'
import { nextThing } from './progress'
import { keepEntry, useGoalKept, useGoalStore } from './store'
import { EntryCard, FewPlates, FlatClimb } from './strips'
import { minutesOf, stepName, stepsOf } from './words'

// Not where Pro is not offered; what was kept stays.
function useShown() {
  const on = useTrySettings((s) => s.goals)
  return useGoalsShown() && on
}
const useEquipment = () => useSettingsStore((s) => s.settings.equipment)

/** A tap on any way in: the goals were opened, and the invitation's days are counted afresh. */
export function openGoals(href: string): void {
  haptic.select()
  keepEntry({ opened: true, seen: [] })
  router.push(href as Href)
}

/** What Home's one button says instead, on a day the plan rests and a session is due. */
export interface Takeover {
  title: string
  sub: string
  main: { title: string; play?: boolean; outline?: boolean; onPress: () => void }
  quiet: { title: string; onPress: () => void }
}

export interface HomeGoal { strip: ReactNode; takeover: Takeover | null }

const NOTHING: HomeGoal = { strip: null, takeover: null }

export function useHomeGoal({ dayOff, busy, rest }: {
  dayOff: boolean
  /** Home already shows something extra. */
  busy: boolean
  /** The hero's own words for a day off: what of the plan is next. */
  rest?: string
}): HomeGoal {
  const { t } = useTranslation()
  const data = useGoalData()
  const access = useAccess()
  const shown = useShown()
  const equipment = useEquipment()
  const running = useWorkoutSession((s) => s.session !== null)
  const { today, next, state, current } = data
  const proToday = useProShownToday(shopAccount(), today)
  const view = data.ready ? homeEntrance({
    shown, today, entry: data.entry, standing: data, facts: data.facts, equipment, running, access,
    next, dayOff, busy, proToday,
  }) : null
  if (!view) return NOTHING

  const session = view.kind === 'due' && next?.kind === 'session' ? next : null
  const min = session ? minutesOf(session.blocks) : 0
  const of = stepsOf(view.goal)
  const goal = t(`goals.entry.goal.${view.goal}`)
  const name = 'step' in view ? stepName(t, view.goal, view.step) : ''
  const climb = () => openGoals('/goal')
  const takeover: Takeover | null = view.kind === 'due' && view.takeover ? {
    title: t(`goals.entry.today.${view.goal}`),
    sub: [t('goals.entry.todayAt', { step: view.step, name }), rest].filter(Boolean).join(' '),
    main: { title: t('goals.entry.todayStart', { min }), onPress: climb },
    quiet: { title: t('goals.entry.restInstead'), onPress: () => { haptic.select(); keepEntry({ rested: today }) } },
  } : null

  return { strip: <HomeStrip key={view.kind} view={view} today={today} words={{ goal, name, min, of }}
    bubble={session && state && current ? nextThing(t, session.blocks, session.test, lastOf(data, data.workouts)) : undefined} />, takeover }
}

function HomeStrip({ view, today, words, bubble }: {
  view: HomeEntrance
  today: string
  words: { goal: string; name: string; min: number; of: number }
  bubble?: string
}) {
  const { t } = useTranslation()
  const { goal, name, min, of } = words
  // Counted when Home is looked at, not when it is only drawn behind another page.
  useFocusEffect(useCallback(() => {
    const patch = drawn(useGoalStore.getState().entry, view, todayStr())
    if (patch) keepEntry(patch)
  }, [view.kind, today])) // eslint-disable-line react-hooks/exhaustive-deps

  const climb = () => openGoals('/goal')
  const card = { testID: 'goal-home', href: '/goal', onOpen: climb }
  const stepOf = (step: number) => t('goals.stepOf', { step, of })
  switch (view.kind) {
    case 'invite': {
      const href = `/goal-start?goal=${view.goal}`
      return (
        <EntryCard testID="goal-home" href={href} onOpen={() => openGoals(href)} title={t(`goals.entry.invite.${view.goal}`)}
          sub={view.priced ? t('goals.entry.priceShort') : t(`goals.entry.steps.${view.goal}`)}
          close={{ label: t('goals.entry.putAway'), onPress: () => keepEntry({ away: true }) }}>
          <FlatClimb goal={view.goal} on={0} />
        </EntryCard>
      )
    }
    case 'due':
      return (
        <EntryCard {...card} title={view.takeover ? stepOf(view.step) : t('goals.entry.due', { goal, name, min })} says={[view.takeover ? '' : stepOf(view.step), bubble].filter(Boolean).join('. ')}>
          <FlatClimb goal={view.goal} on={view.step} bubble={bubble} />
        </EntryCard>
      )
    case 'rest':
      return <EntryCard {...card} lead={<FewPlates on={Math.min(3, view.step)} />} title={view.from ? t('goals.entry.onDay', { goal, day: formatDay(view.from, 'weekdayLong') }) : goal} sub={stepOf(view.step)} />
    case 'over':
      return (
        <EntryCard {...card} title={t('goals.entry.overTitle')} sub={t('goals.entry.overSays', { step: view.step })}
          close={{ label: t('goals.entry.putAway'), onPress: () => keepEntry({ overAway: true }) }}>
          <FlatClimb goal={view.goal} on={view.step} />
        </EntryCard>
      )
    case 'reached':
      return (
        <EntryCard {...card} title={t('goals.climb.done')} sub={t(`goals.short.${view.goal}`)}>
          <FlatClimb goal={view.goal} on={of + 1} />
        </EntryCard>
      )
  }
}

function TrainCardOn() {
  const { t } = useTranslation()
  const data = useGoalData()
  const access = useAccess()
  const equipment = useEquipment()
  const goal = data.current
  const on = goal && data.state && data.next ? Math.min(stepNow(data.state, data.next), stepsOf(goal)) : undefined
  // Train keeps its way in when nothing is offered anywhere else.
  const offer = hasGoal(data) ? null : offered(data.facts ?? NO_FACTS, equipment)
  const title = offer ? t(`goals.entry.invite.${offer}`) : t('goals.card.train')
  const sub = goal && on ? t('goals.card.trainOn', { goal: t(`goals.short.${goal}`), step: on, of: stepsOf(goal) })
    : offer ? [t(`goals.entry.steps.${offer}`), priced(access) ? t('goals.entry.price') : ''].filter(Boolean).join(' ') : undefined
  return <EntryCard testID="goal-train-card" href="/goal" onOpen={() => openGoals('/goal')} title={title} sub={sub} lead={<FewPlates on={on ? Math.min(3, on) : 0} />} />
}

export function TrainCard() {
  return useShown() ? <TrainCardOn /> : null
}

function ExerciseCardOn({ exercise }: { exercise: Exercise }) {
  const { t } = useTranslation()
  const kept = useGoalKept()
  const access = useAccess()
  const equipment = useEquipment()
  const shown = useShown()
  const goal: Goal | null = kept.ready ? exerciseEntrance({ shown, standing: kept, facts: kept.facts, equipment }, exercise) : null
  if (!goal) return null
  const href = `/goal-start?goal=${goal}`
  return (
    <EntryCard testID="goal-exercise" href={href} onOpen={() => openGoals(href)} title={t(`goals.entry.exercise.${goal}`)}
      sub={[t(`goals.entry.steps.${goal}`), priced(access) ? t('goals.entry.priceShort') : ''].filter(Boolean).join(' ')}>
      <FlatClimb goal={goal} on={0} />
    </EntryCard>
  )
}

/** Nothing is read for a move that stands on no climb. */
export function ExerciseCard({ exercise }: { exercise: Exercise }) {
  return climbOf(exercise) ? <ExerciseCardOn exercise={exercise} /> : null
}

/** The goal pages being there at all counts as opened: no pop-up asks about them afterwards. */
export function useOpened(): void {
  const { ready, entry } = useGoalKept()
  useEffect(() => { if (ready && !entry.opened) keepEntry({ opened: true }) }, [ready, entry.opened])
}

const BARE: readonly Gear[] = []

/** What the app's own mascot has on, outside the goal pages. */
export function useHomeGear(): readonly Gear[] {
  const worn = useWorn()
  return useShown() ? worn : BARE
}
