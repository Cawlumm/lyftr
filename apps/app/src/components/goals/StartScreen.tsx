// From a goal picked to its first session: why, how much now, how often, what a week is, a reminder,
// where to begin. One question a page; left anywhere, it comes back to the same one.
// "Find my step again" is the tries alone.
import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { Redirect, router, useLocalSearchParams, type Href } from 'expo-router'
import { addDays, formatDay, sessionTitle, todayStr, useTranslation, utcOffsetMinutes, type Translate } from '@lyftr/shared'
import { nextFor } from '@lyftr/shared/src/pro/goals/next'
import { startTest, type Answer, type Question } from '@lyftr/shared/src/pro/goals/start'
import { PLANS, type Goal } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, Loading } from '../ui'
import { haptic } from '../../lib/haptics'
import { useWorkoutSession } from '../../lib/lyftr'
import { Answers, Page, type Answer as Choice } from './Ask'
import { useWarmClimb } from './climbArt'
import { moveOfKept, othersOf } from './data'
import { hasGoal, priced } from './entrances'
import { ensureExercises } from './exercises'
import { MoveFigure } from './figures'
import { MiniClimb } from './MiniClimb'
import { phoneNotifications } from '../../lib/notifications'
import { useAccess } from '../../shop'
import { remindFromNow, TimePage } from './Remind'
import { runningPlace, startGoalSession } from './session'
import { addMove, keep, setState, useGoalKept, useGoalStore, type Why } from './store'
import { Week } from './Week'
import { minutesOf, stepName } from './words'

const FLOOR_QUESTION: Question = { ask: 'floor' }
const BEGINNING: Answer[] = ['beginning']
const toClimb = () => router.replace('/goal' as Href)

type PageName = 'why' | 'much' | 'days' | 'week' | 'remind' | 'time' | 'way' | 'tries'

// Where nothing can remind (a browser), the question is not asked.
// `asked`: the pop-up has had the floor question already.
const pagesOf = (goal: Goal, remind: boolean | null, asked?: boolean): PageName[] => [
  'why', ...(goal === 'pushups' && !asked ? ['much' as const] : []), 'days', 'week',
  ...(!phoneNotifications.supported() ? [] : remind ? ['remind' as const, 'time' as const] : ['remind' as const]),
  'way', 'tries',
]

/** The start test's answer is the goal's beginning, or, taken again, a move. */
function begin(goal: Goal, step: number): void {
  if (useGoalStore.getState().states[goal]) addMove(goal, step, true)
  else {
    const days = useGoalStore.getState().days
    setState({ goal, began: todayStr(), start: step, moves: [], sessions: [], ...(days && { days }) })
    // Nothing shown yet: the climb walks up to where the questions placed him.
    keep({ walked: { ...useGoalStore.getState().walked, [goal]: { step: 0, fill: 0 } } })
  }
  keep({ current: goal, intro: null })
  if (useGoalStore.getState().remind) remindFromNow()
}

export function StartScreen() {
  const params = useLocalSearchParams<{ goal?: string; again?: string }>()
  const goal = params.goal === 'pushups' || params.goal === 'pullup' ? params.goal : null
  const { ready } = useGoalKept()
  if (!ready) return <Loading />
  if (!goal) return <Redirect href={'/goal' as Href} />
  return <Start key={goal} goal={goal} again={!!params.again} />
}

function Start({ goal, again }: { goal: Goal; again: boolean }) {
  const { t } = useTranslation()
  const kept = useGoalKept()
  const access = useAccess()
  const running = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  const { height } = useWindowDimensions()
  const [retake, setRetake] = useState<Answer[]>([])
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  // Begun and on the way out: the questions are put away, and the first of them must not show again.
  const [leaving, setLeaving] = useState(false)
  const intro = !again && kept.intro?.goal === goal ? kept.intro : null
  const pages = pagesOf(goal, kept.remind, intro?.asked)
  // One left on a page that is gone goes on to the next.
  const page: PageName = again ? 'tries' : intro?.page === 'health' ? 'way' : (intro?.page as PageName | undefined) ?? 'why'
  const answers = again ? retake : intro?.answers ?? []
  const at = pages.indexOf(page)
  useWarmClimb(page === 'way' || page === 'tries')

  const go = (to: PageName, next: Answer[] = answers) => keep({ intro: { ...intro, goal, page: to, answers: next } })
  const onward = (next?: Answer[]) => go(pages[at + 1], next)
  // A yes is asked when; a no, and a time once set, go on to what to check.
  const afterAsk = (yes: boolean) => go(yes ? 'time' : 'way')
  const toChoice = () => { keep({ intro: null }); toClimb() }
  const back = () => (at === 0 ? toChoice() : go(pages[at - 1]))
  // The goal was the first question, on the page before these.
  const total = pages.length + 1
  const count = { step: at + 2, total, onBack: back }

  if (leaving) return <Loading />

  if (page === 'why') {
    const why: Why[] = ['strong', 'keepUp', 'look', 'fun', 'other']
    return (
      <Page {...count} pose="mascotBuddy" title={t(`goals.why.askFor.${goal}`)} onSkip={() => { keep({ why: null }); onward() }}>
        <Answers<Why> label={t(`goals.why.askFor.${goal}`)} value={kept.why} answers={why.map((value) => ({ value, label: t(`goals.why.${value}`) }))}
          onPick={(value) => { keep({ why: value }); onward() }} />
        {/* A tap on Home showed only the short line. Somebody with a goal has had the whole one. */}
        {priced(access) && !hasGoal(kept) ? <AppText variant="bodySemibold" className="text-center">{t('goals.entry.price')}</AppText> : null}
      </Page>
    )
  }
  if (page === 'much') {
    return (
      <Page {...count} pose="mascotLens" title={t('goals.start.floor')} subtitle={t('goals.start.noTry')}>
        <Answers<Answer> label={t('goals.start.floor')} value={answers[0]} answers={choices(t, FLOOR_QUESTION)} onPick={(value) => onward([value])} />
      </Page>
    )
  }
  if (page === 'days') {
    return (
      <Page {...count} pose="mascotPlate" title={t('goals.days.ask')} subtitle={t('goals.days.sub')} cta={{ label: t('goals.days.in'), disabled: kept.days === null, arrow: false, onPress: () => { haptic.commit(); onward() } }}>
        <Answers<2 | 3> stay label={t('goals.days.ask')} value={kept.days} answers={([2, 3] as const).map((value) => ({ value, label: t('goals.days.option', { count: value }) }))}
          onPick={(days) => keep({ days })} />
      </Page>
    )
  }
  if (page === 'week') {
    const days = kept.days ?? 3
    const today = todayStr()
    // A shape of a week, a rest day or two between: the plan itself asks for no weekday.
    const on = days === 2 ? [0, 3] : [0, 2, 4]
    const week = Array.from({ length: 7 }, (_, i) => ({ day: addDays(today, i), mark: on.includes(i) ? 'plate' as const : 'none' as const }))
    return (
      <Page {...count} pose="mascotWalk1" title={t('goals.week.title')} cta={{ label: t('goals.start.next'), onPress: () => onward() }}>
        <Week days={week} label={t('goals.week.rowSays', { days: on.map((i) => formatDay(week[i].day, 'weekdayLong')).join(', ') })} />
        <View className="gap-1">
          <AppText variant="heading" role="none" className="text-center text-[21px] leading-[27px]">{t('goals.week.sessions', { count: days, min: firstMinutes(goal, answers) })}</AppText>
          <AppText variant="body" color="secondary" className="text-center">{t('goals.week.between')}</AppText>
        </View>
      </Page>
    )
  }
  if (page === 'remind') {
    return (
      <Page {...count} pose="mascotRest" title={t('goals.remind.ask')} subtitle={t('goals.remind.sub')}>
        <Answers<boolean> label={t('goals.remind.ask')} value={kept.remind}
          answers={[{ value: true, label: t('goals.remind.yes') }, { value: false, label: t('goals.remind.no') }]}
          onPick={(remind) => { keep({ remind }); afterAsk(remind) }} />
      </Page>
    )
  }
  if (page === 'time') return <TimePage {...count} onDone={() => afterAsk(false)} />
  // What was said about the floor picks where the tries begin.
  const floor = goal === 'pushups' && answers[0] !== 'beginning' ? answers.slice(0, 1) : []
  if (page === 'way') {
    return (
      <Page {...count} pose="mascotKey" title={t('goals.start.where')}>
        <Answers<'beginning' | 'find'> label={t('goals.start.where')}
          answers={[
            { value: 'beginning', label: t('goals.start.beginning'), detail: t('goals.start.beginningSays') },
            { value: 'find', label: t('goals.start.find'), detail: t('goals.start.findSays') },
          ]}
          onPick={(way) => onward(way === 'beginning' ? BEGINNING : floor)} />
      </Page>
    )
  }

  // The tries, and what came of them.
  const answer = (value: Answer) => (again ? setRetake([...retake, value]) : go('tries', [...answers, value]))
  // Back takes the last answer; with none left, the page before.
  const undo = () => {
    if (again) { if (retake.length) setRetake(retake.slice(0, -1)); else toClimb() }
    else if (answers[0] !== 'beginning' && answers.length > floor.length) go('tries', answers.slice(0, -1))
    else go('way')
  }
  const found = startTest(goal, answers)

  if (!found.done) {
    const asked = found.question
    const say = words(t, asked)
    return (
      <Page turn={answers.length} step={again ? undefined : total} total={total} onBack={undo} pose="mascotLens" title={say}
        subtitle={asked.ask === 'hang_seconds' || asked.ask === 'hold_seconds' ? t('goals.start.noMax') : asked.ask === 'five' && answers.length > 1 ? t('goals.start.rest') : undefined}>
        {asked.ask === 'floor' ? null : <MoveFigure move={moveFor(asked)} height={Math.min(asked.ask === 'five' ? 180 : 220, height * 0.26)} />}
        <Answers<Answer> label={say} answers={choices(t, asked)} onPick={answer} />
      </Page>
    )
  }

  if ('already' in found) {
    return <Page onBack={undo} pose="mascotLookup" title={t('goals.start.already')} cta={{ label: t('goals.start.another'), arrow: false, onPress: () => { keep({ current: null }); toChoice() } }} />
  }

  const climbOnly = () => { setLeaving(true); begin(goal, found.step); toClimb() }
  const first = async () => {
    if (busy) return
    haptic.commit()
    setBusy(true)
    setOffline(false)
    try {
      // Made while there is a network; a start without one asks for it again, and says why.
      await ensureExercises(goal)
    } catch {
      setBusy(false)
      setOffline(true)
      return
    }
    setLeaving(true)
    begin(goal, found.step)
    const now = useGoalStore.getState()
    const next = nextFor({ state: now.states[goal]!, workouts: now.seen, today: todayStr(), now: new Date().toISOString(), tz_offset_minutes: utcOffsetMinutes(), moveOf: moveOfKept(now.exercises), others: othersOf(now.states, goal) })
    if (next.kind !== 'session' || next.due === 'wait') { toClimb(); return }
    const how = await startGoalSession(goal, next, t('goals.sessionName', { goal: t(`goals.short.${goal}`), step: next.step }), now.seen).catch(() => 'offline' as const)
    router.replace((how === 'offline' ? '/goal' : runningPlace()) as Href)
  }

  return (
    <Page onBack={undo} title={t('goals.start.result', { step: found.step, of: PLANS[goal].length, name: stepName(t, goal, found.step) })}
      error={offline ? t('goals.note.needNet') : null}
      // One workout at a time: the answers are kept, and this page is here again after it.
      subtitle={!again && running !== null ? t('train.running', { name: running }) : undefined}
      cta={again ? { label: t('goals.start.go'), arrow: false, onPress: climbOnly }
        : running !== null ? { label: t('goals.climb.running'), arrow: false, onPress: () => { router.push(runningPlace() as Href) } }
        : { label: t('goals.start.first'), busy, arrow: false, onPress: () => { void first() } }}
      others={again ? undefined : [{ label: t('goals.start.go'), onPress: climbOnly }]}>
      <MiniClimb goal={goal} step={found.step} />
    </Page>
  )
}

/** The first week's session length, from the plan itself: the step the tries would begin at. */
function firstMinutes(goal: Goal, answers: readonly Answer[]): number {
  const found = startTest(goal, answers)
  const step = !found.done && found.question.ask === 'five' ? found.question.level : 1
  const next = nextFor({ state: { goal, began: todayStr(), start: step, moves: [], sessions: [] }, workouts: [], today: todayStr(), now: new Date().toISOString(), tz_offset_minutes: utcOffsetMinutes(), moveOf: () => undefined, others: [] })
  return next.kind === 'session' ? minutesOf(next.blocks) : 0
}

const words = (t: Translate, q: Question) => t(({ floor: 'goals.start.floor', five: 'goals.start.five', strict_pullup: 'goals.start.strict', hang_seconds: 'goals.start.hang', hold_seconds: 'goals.start.hold' } as const)[q.ask])

const moveFor = (q: Exclude<Question, { ask: 'floor' }>) => (q.ask === 'five' ? PLANS.pushups[q.level - 1].work[0].move : q.ask === 'strict_pullup' ? 'pullup' : q.ask === 'hang_seconds' ? 'hang' : 'top_hold')

function choices(t: Translate, q: Question): Choice<Answer>[] {
  const yes = { value: 'yes' as const, label: t('goals.start.yes') }
  const no = { value: 'no' as const, label: t('goals.start.no') }
  if (q.ask === 'floor') {
    return ([['not_yet', 'goals.start.floorNotYet'], ['a_few', 'goals.start.floorSome'], ['five_or_more', 'goals.start.floorFive'], ['not_sure', 'goals.start.floorNotSure']] as const)
      .map(([value, key]) => ({ value, label: t(key) }))
  }
  if (q.ask === 'strict_pullup') return [yes, no]
  // The floor is always there to try on.
  if (q.ask === 'five') return q.level === 6 ? [yes, no] : [yes, no, { value: 'no_surface', label: t('goals.start.noSurface') }]
  const none = { value: 0, label: t('goals.start.notYet') }
  const few = { value: 3, label: t('goals.start.few') }
  if (q.ask === 'hold_seconds') return [none, few, { value: 5, label: t('goals.start.s5') }]
  return [none, few, { value: 20, label: t('goals.start.s20') }, { value: 30, label: t('goals.start.s30') }]
}
