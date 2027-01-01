// The climb, and what stands in front of it: choosing a goal, and a step or a goal just passed.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Redirect, router, useFocusEffect, type Href } from 'expo-router'
import {
  addDays, nextPlannedDay, nextWorkoutDay, sessionTitle, shortExerciseName, daysBetween, formatDay, todayStr, upcomingDayLabel, useTranslation, workoutDay, type Program, type Translate,
} from '@lyftr/shared'
import { jumpsFor, leaveOut, practiceFor, type Jump as Try, type Next } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, TIMED, type Goal } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, Button, Loading, SettingsRow, Sheet, SheetHead, Toggle } from '../ui'
import { haptic } from '../../lib/haptics'
import { client, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { usePickedDay } from '../../lib/pickedDay'
import { usePendingUploads } from '../../lib/pendingUploads'
import { useAccess } from '../../shop'
import { QuietLink } from './bits'
import { Answers, Page } from './Ask'
import { Climb } from './Climb'
import { Jump } from './Jump'
import { ClimbNote, type Note } from './Notes'
import { standsAt } from '@lyftr/shared/src/pro/goals/moves'
import { moveOfKept, useGoalData, weeksInARow, type GoalData } from './data'
import { useWorn } from './gear'
import { GoalArt } from './GoalArt'
import { Passed, Reached, type Stat } from './Passed'
import { ClimbReminder } from './Remind'
import { nextThing, testShare } from './progress'
import { isOurs, lastOf, runningPlace, startGoalSession } from './session'
import { addMove, keep, setRow, told, wear } from './store'
import { howText, minutesOf, stepName, testText, whyLine, winTitle, workLines } from './words'

const MEDAL = 'medal' as const
const go = (href: string) => router.push(href as Href)
// The goal and the seven questions after it.
const PAGES = 8
const back = () => (router.canGoBack() ? router.back() : router.replace('/'))

// "From Wednesday": tomorrow goes by its name too, since "Tomorrow" is written to stand alone.
const midSentence = (day: string) => (daysBetween(todayStr(), day) === 1 ? formatDay(day, 'weekdayLong') : upcomingDayLabel(day))

export function GoalScreen() {
  const data = useGoalData()
  if (!data.ready) return <Loading />
  if (!data.current && data.intro) return <Redirect href={`/goal-start?goal=${data.intro.goal}` as Href} />
  if (!data.current) return <ChooseGoal data={data} onClose={back} />
  if (!data.state || !data.next) return <Redirect href={`/goal-start?goal=${data.current}` as Href} />
  return <OnGoal data={data} goal={data.current} next={data.next} />
}

export function ChooseGoal({ data, onClose }: { data: Pick<GoalData, 'states'>; onClose: () => void }) {
  const { t } = useTranslation()
  const goals: Goal[] = ['pushups', 'pullup']
  return (
    <Page step={1} total={PAGES} onBack={onClose} pose="mascotBoard" title={t('goals.choose.ask')}>
      <Answers<Goal> label={t('goals.choose.ask')}
        answers={goals.map((g) => ({ value: g, label: t(`goals.name.${g}`), detail: t(`goals.choose.${g}`), picture: <GoalArt goal={g} /> }))}
        onPick={(goal) => {
          // One already begun goes on from where it was.
          if (data.states[goal]) keep({ current: goal })
          else go(`/goal-start?goal=${goal}`)
        }} />
    </Page>
  )
}

/** The lifts of the next planned day the session stands in for, and whether that day is tomorrow. */
function useLeftOut(goal: Goal, next: Next, workouts: GoalData['workouts']): { names: string[]; tomorrow: boolean } {
  const [programs, setPrograms] = useState<Program[]>([])
  const pending = usePendingUploads()
  const daysPerWeek = useSettingsStore((s) => s.settings.days_per_week)
  const trained = workouts.map(workoutDay)
  const today = todayStr()
  const { picked } = usePickedDay(trained, today)
  useFocusEffect(useCallback(() => {
    client.programAPI.list({ limit: 100 }).then((r) => setPrograms(r ?? []), () => {})
  }, []))
  if (next.kind !== 'session') return { names: [], tomorrow: false }
  const day = nextPlannedDay(programs, pending.map((e) => e.payload))?.day
  const names = leaveOut(goal, next.blocks, day?.exercises ?? [], next.step).map((e) => shortExerciseName(e.exercise?.name ?? ''))
  return { names, tomorrow: !!day && nextWorkoutDay({ daysPerWeek: daysPerWeek ?? 0, trained, today, picked }) === addDays(today, 1) }
}

function stats(t: Translate, data: GoalData, goal: Goal, step: number): Stat[] {
  const state = data.states[goal]!
  const move = PLANS[goal][step - 1].test[0][0].move
  const moveOf = moveOfKept(data.exercises)
  const timed = TIMED.includes(move)
  const starts = new Set((state.sessions ?? []).map((s) => Date.parse(s.started_at)))
  const mine = data.workouts.filter((w) => starts.has(Date.parse(w.started_at)))
  const best = Math.max(0, ...mine.flatMap((w) => (w.exercises ?? []).filter((e) => moveOf(e) === move).flatMap((e) => (e.sets ?? []).map((s) => (timed ? s.duration : s.reps) ?? 0))))
  const of = PLANS[goal].length
  return [
    { label: t(timed ? 'goals.passed.bestHang' : 'goals.passed.bestReps'), value: best, say: (n) => (timed ? t('goals.passed.secs', { n }) : String(n)) },
    { label: t('goals.passed.workouts'), value: mine.length, say: String },
    { label: t('goals.passed.steps'), value: step, say: (n) => t('goals.passed.of', { n, of }) },
  ]
}

function OnGoal({ data, goal, next }: { data: GoalData; goal: Goal; next: Next }) {
  const { t } = useTranslation()
  const worn = useWorn()
  const access = useAccess()
  const session = useWorkoutSession((s) => s.session)
  const state = data.state!
  const of = PLANS[goal].length
  const step = next.kind === 'reached' ? of + 1
    : next.kind === 'session' ? next.step
      : standsAt(state).step
  const on = Math.min(step, of)
  const [plate, setPlate] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const left = useLeftOut(goal, next, data.workouts)
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  useEffect(() => { void fetchSettings() }, [fetchSettings])
  const [jump, setJump] = useState<Try | null>(null)
  const jumps = data.input ? jumpsFor(data.input) : []

  const up = next.kind === 'session' ? next.suggestions.find((s) => s.code === 'move_up') : undefined
  const passedKey = `${goal}:${on}:${(state.sessions ?? []).length}`
  // "Stay on this step" records no move: it takes the question away until the next session.
  const stays = data.closer === passedKey
  // The goal just reached: the climb takes him to the top first, then comes its moment.
  const shown = data.walked[goal]
  const [climbing, setClimbing] = useState<'no' | 'now' | 'done'>('no')
  const unmarked = next.kind === 'reached' && data.stood[goal] !== of + 1
  if (unmarked && climbing === 'no' && shown && shown.step > 0 && shown.step <= of) setClimbing('now')
  const winning = (up && data.stayed !== passedKey) || (unmarked && climbing !== 'now')
  const topped = () => setClimbing('done')
  useEffect(() => {
    if (!winning && climbing !== 'now' && data.stood[goal] !== step) keep({ stood: { ...data.stood, [goal]: step } })
  }, [winning, climbing, data.stood, goal, step])

  if (winning && next.kind === 'reached') {
    return (
      <Reached goal={goal} title={winTitle(t, goal, of)} sub={[t('goals.passed.goal'), whyLine(t, data.why)].filter(Boolean).join(' ')} best={stats(t, data, goal, of)[0]}
        put={t('goals.passed.done')} onPut={() => {
          // This was the medal's page too: he keeps it on, and it gets no other.
          if (!data.told.includes(MEDAL)) { told(MEDAL); wear(MEDAL, true) }
          keep({ stood: { ...data.stood, [goal]: of + 1 } })
        }} />
    )
  }
  if (winning && up?.to) {
    return (
      <Passed title={winTitle(t, goal, on)} sub={[t('goals.passed.next', { step: on, name: stepName(t, goal, up.to) }), whyLine(t, data.why)].filter(Boolean).join(' ')} stats={stats(t, data, goal, on)}
        put={t('goals.passed.put')} onPut={() => { haptic.commit(); addMove(goal, up.to!) }}
        stay={t('goals.passed.stay')} onStay={() => keep({ stayed: passedKey })} />
    )
  }

  if (jump) return <Jump goal={goal} jump={jump} onClose={() => setJump(null)} />

  const moveOf = moveOfKept(data.exercises)
  const bubble = next.kind === 'reached' ? t('goals.climb.done')
    : next.kind !== 'session' ? undefined
      : next.passes >= 1 ? t('goals.climb.once') : nextThing(t, next.blocks, next.test, lastOf(data, data.workouts))
  // Only a "no" from the store closes the door.
  const locked = !next.free.open && access.pro === false
  const fill = next.kind === 'session' ? testShare(state, next.step, next.test, data.workouts, moveOf) : 0

  return (
    <>
      <Climb goal={goal} step={step} bubble={bubble} fill={fill} weeks={weeksInARow(data)} worn={worn}
        plates={new Set(data.earned.plates.filter((p) => p.goal === goal).map((p) => p.step))}
        onBack={back} onThings={() => go('/goal-things')} onPlate={setPlate}
        onWalked={climbing === 'now' ? topped : undefined}>
        {foot()}
        {next.kind === 'reached' || locked ? null : <ClimbReminder />}
      </Climb>
      <Sheet open={plate !== null} onClose={() => setPlate(null)} labelledBy="goal-plate-title">
        {plate !== null ? (
          <View>
            <SheetHead titleId="goal-plate-title" title={stepName(t, goal, plate)} sub={t('goals.stepOf', { step: plate, of })} onClose={() => setPlate(null)} />
            <View className="gap-1 px-[22px] pt-2">
              <AppText variant="subheading">{t('goals.work.title')}</AppText>
              {workLines(t, PLANS[goal][plate - 1]).map((line) => <AppText key={line} variant="body">{line}</AppText>)}
              <AppText variant="body" color="secondary">{howText(t, PLANS[goal][plate - 1].work[0].move, unit)}</AppText>
              <AppText variant="subheading" className="pt-3">{t('goals.work.pass')}</AppText>
              <AppText variant="body">{testText(t, PLANS[goal][plate - 1].test)}</AppText>
              {PLANS[goal][plate - 1].work.some((w) => w.move === 'row') ? (
                <SettingsRow label={t('goals.row.have')} description={t('goals.row.without')} right={<Toggle value={state.row !== false} onValueChange={(row) => setRow(goal, row)} accessibilityLabel={t('goals.row.have')} />} />
              ) : null}
              {stepActions(plate)}
              <QuietLink title={t('goals.climb.findMine')} onPress={() => { setPlate(null); go(`/goal-start?goal=${goal}&again=1`) }} />
            </View>
          </View>
        ) : null}
      </Sheet>
    </>
  )

  /** A finished plate can be done again; a later one the rules allow can be tried for. */
  function stepActions(n: number) {
    if (session !== null) return null
    const practice = data.input ? practiceFor(data.input, n) : null
    const later = jumps.find((j) => j.step === n)
    const free = practice?.free ?? (next.kind === 'session' ? next.free : undefined)
    if (free && !free.open && access.pro === false) return null
    return (
      <View className="pt-3">
        {practice && practice.due !== 'wait' ? <Button variant="secondary" size="pill" title={t('goals.climb.practise')} onPress={() => {
          setPlate(null)
          begin({ step: practice.step, blocks: practice.blocks, practice: true })
        }} /> : null}
        {later ? <Button variant="secondary" size="pill" title={t('goals.climb.jump')} onPress={() => { setPlate(null); setJump(later) }} /> : null}
      </View>
    )
  }

  function begin(planned: Parameters<typeof startGoalSession>[1]) {
    if (busy) return
    haptic.commit()
    setBusy(true)
    setFailed(false)
    startGoalSession(goal, planned, t('goals.sessionName', { goal: t(`goals.short.${goal}`), step: planned.step }), data.workouts)
      .then((how) => {
        setBusy(false)
        if (how === 'offline') setFailed(true)
        else go(runningPlace())
      }, () => { setBusy(false); setFailed(true) })
  }

  function foot() {
    const running = session !== null
    const ours = running && isOurs(data, session.started_at) && data.running?.goal === goal
    const note = (text: string) => <AppText variant="bodySemibold" color="secondary" className="pb-1 text-center">{text}</AppText>

    if (running) {
      return (
        <>
          {ours ? null : note(t('train.running', { name: sessionTitle(session) }))}
          <Button size="pill" title={t(ours ? 'goals.climb.goOn' : 'goals.climb.running')} onPress={() => go(runningPlace())} />
        </>
      )
    }
    if (next.kind === 'reached') return <Button size="pill" title={t('goals.choose.other')} onPress={() => keep({ current: null })} />
    if (locked) {
      return (
        <View testID="goal-free-over">
          <AppText variant="bodySemibold" className="pb-3 text-center">{t('goals.free.over')}</AppText>
          <Button size="pill" title={t('goals.free.go')} onPress={() => router.push({ pathname: '/pro', params: { from: 'goal' } } as never)} />
          <QuietLink title={t('goals.free.notNow')} onPress={back} underline={false} />
        </View>
      )
    }
    if (next.kind === 'start_test') return <Button size="pill" title={t('goals.climb.findAgain')} onPress={() => go(`/goal-start?goal=${goal}&again=1`)} />

    const wait = next.due === 'wait'
    const minutes = minutesOf(next.blocks)
    const why = whyLine(t, data.why)
    // Most important first: safety and what starts small again, what we need answered, what may
    // keep them here, and what today's plan replaces.
    const notes: Note[] = []
    const add = (id: string, node: ReactNode) => notes.push({ id, node })
    if (next.why.some((w) => w === 'break' || w === 'long_break')) add('break', note([t('goals.note.break'), why].filter(Boolean).join(' ')))
    if (next.why.includes('deload')) add('deload', note(t('goals.note.deload')))
    if (next.why.includes('lowerings_again')) add('lowerings', note(t('goals.note.lowerings')))
    const offers = next.suggestions.filter((s) => s.code !== 'fewer_sets' && s.code !== 'move_up' && !(stays && s.code === 'needs_closer'))
    const offer = (s: (typeof offers)[number]) => add(s.code, (
      <View className="items-center pb-1">
        {note(t(`goals.suggest.${s.code}` as 'goals.suggest.half_step'))}
        {s.code === 'early_test' || s.code === 'step_back' ? (
          <QuietLink title={t(s.code === 'step_back' ? 'goals.suggest.step_backDo' : 'goals.suggest.early_testDo')} onPress={() => addMove(goal, s.to!)} />
        ) : null}
        {s.code === 'long_step' || s.code === 'needs_closer' ? (
          <View className="flex-row flex-wrap justify-center gap-3 pb-1">
            {s.code === 'needs_closer' ? <Button size="sm" variant="secondary" title={t('goals.suggest.stay')} onPress={() => keep({ closer: passedKey })} /> : null}
            <Button size="sm" variant="secondary" title={t('goals.suggest.step_backDo')} onPress={() => addMove(goal, s.to!)} />
          </View>
        ) : null}
        {s.code === 'half_step' || s.code === 'new_start_test' ? <QuietLink title={t('goals.climb.findAgain')} onPress={() => go(`/goal-start?goal=${goal}&again=1`)} /> : null}
      </View>
    ))
    const holds = (code: string) => code === 'needs_closer' || code === 'long_step'
    offers.filter((s) => !holds(s.code)).forEach(offer)
    offers.filter((s) => holds(s.code)).forEach(offer)
    const names = left.names.join(', ')
    if (names && !wait) add('leave', note(t('goals.note.leave', { names })))
    if (left.tomorrow && names && !wait) add('tomorrow', note(t('goals.note.tomorrow')))
    return (
      <>
        {failed ? <AppText variant="bodySemibold" color="error" role="alert" className="pb-1 text-center">{t('goals.note.needNet')}</AppText> : null}
        <ClimbNote notes={notes} round={passedKey} />
        {/* Stayed on a passed step: the way up is kept, and is no note. */}
        {up ? <QuietLink title={t('goals.suggest.early_testDo')} onPress={() => addMove(goal, up.to!)} /> : null}
        {/* A rest day says so in one line: there is nothing to press. */}
        {wait ? note(!next.waits || !next.from ? t('goals.climb.rest')
          : next.from === data.today ? t('goals.note.waitToday')
            : next.waits === 'hard_work' && names ? t('goals.note.wait.instead', { names })
              : t(`goals.note.wait.${next.waits}`, { day: midSentence(next.from) })) : null}
        {/* A question about what is safe to use is answered before there is anything to start. */}
        {wait ? null : next.askRow ? (
          <View className="gap-2 pb-1">
            <AppText variant="heading" role="none" className="text-center text-[18px] leading-[23px]">{t('goals.row.ask')}</AppText>
            <View className="flex-row gap-3">
              <View className="flex-1"><Button variant="secondary" size="pill" title={t('goals.start.yes')} onPress={() => setRow(goal, true)} /></View>
              <View className="flex-1"><Button variant="secondary" size="pill" title={t('goals.start.no')} onPress={() => setRow(goal, false)} /></View>
            </View>
          </View>
        ) : <Button size="pill" title={t('goals.climb.start', { min: minutes })} disabled={busy} onPress={() => begin(next)} />}
      </>
    )
  }
}
