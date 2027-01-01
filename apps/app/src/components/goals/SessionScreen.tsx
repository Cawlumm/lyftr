// A goal session, one set a screen, on the workout that is running. Nothing about the workout lives
// here: leave, lose the app or the network, and it is where it was.
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { Redirect, router, type Href } from 'expo-router'
import { elapsedSeconds, useTranslation } from '@lyftr/shared'
import { isDeciding } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, TIMED, type Move } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, Loading, Button, Sheet, SheetHead } from '../ui'
import { haptic } from '../../lib/haptics'
import { useWorkoutSession } from '../../lib/lyftr'
import { useRestTimer } from '../../hooks/useRestTimer'
import { RestStrip } from '../workouts/gym/RestStrip'
import { useRunningSeconds } from '../workouts/gym/useRunningSeconds'
import { GoalPage, QuietLink } from './bits'
import { After } from './After'
import { CheckedSheet } from './CheckedSheet'
import { moveOfKept } from './data'
import type { Gear } from './rewards'
import { SetView } from './SetView'
import { finishGoalSession, isOurs, kneel, stoppedAt, tickGoalSet } from './session'
import { useGoalKept, type Running } from './store'

const climb = () => router.replace('/goal' as Href)
const leave = () => (router.canGoBack() ? router.back() : climb())

type End = { at: 'saving' | 'failed' } | { at: 'after'; gear?: Gear }

export function SessionScreen() {
  const { t } = useTranslation()
  const kept = useGoalKept()
  const session = useWorkoutSession((s) => s.session)
  const hydrated = useWorkoutSession((s) => s.isHydrated)
  const [end, setEnd] = useState<End | null>(null)

  const finish = async () => {
    const saved = !!useWorkoutSession.getState().session?.exercises.some((e) => e.sets.some((s) => s.completed))
    useWorkoutSession.getState().clearRest()
    setEnd({ at: 'saving' })
    try {
      const { gear, practice } = await finishGoalSession()
      if (!saved || practice) climb()
      else setEnd({ at: 'after', gear })
    } catch {
      setEnd({ at: 'failed' })
    }
  }

  const running = kept.running
  const ours = !!session && !!running && isOurs(kept, session.started_at)
  const open = ours ? session.exercises.flatMap((e, exIdx) => e.sets.map((s, setIdx) => ({ exIdx, setIdx, done: s.completed }))) : []
  const current = open.find((s) => !s.done)
  // The last set was ticked, here or before the app closed.
  const allDone = ours && !current
  const finishing = useRef(false)
  useEffect(() => {
    if (!allDone || end || finishing.current) return
    finishing.current = true
    void finish()
  }, [allDone, end])

  if (end?.at === 'after') return <After gear={end.gear} onDone={climb} />
  if (end?.at === 'failed') {
    return (
      <GoalPage foot={(
        <View className="gap-1">
          <Button size="pill" title={t('goals.set.retry')} onPress={() => { void finish() }} />
          <QuietLink title={t('goals.set.open')} onPress={() => router.replace('/workouts/active')} />
        </View>
      )}>
        <View className="flex-1 justify-center px-5"><AppText variant="heading" role="alert" className="text-center">{t('goals.set.saveFailed')}</AppText></View>
      </GoalPage>
    )
  }
  if (end?.at === 'saving') return <Loading />
  if (!kept.ready || !hydrated) return <Loading />
  if (!ours || !current) return ours ? <Loading /> : <Redirect href={'/goal' as Href} />

  return <CurrentSet key={`${current.exIdx}:${current.setIdx}:${open.length}`} running={running} exIdx={current.exIdx} setIdx={current.setIdx}
    done={open.filter((s) => s.done).length} total={open.length} exercises={kept.exercises} />
}

function CurrentSet({ running, exIdx, setIdx, done, total, exercises }: {
  running: Running
  exIdx: number
  setIdx: number
  done: number
  total: number
  exercises: ReturnType<typeof useGoalKept>['exercises']
}) {
  const { t } = useTranslation()
  const row = useWorkoutSession((s) => s.session!.exercises[exIdx])
  const set = row.sets[setIdx]
  const rest = useRestTimer()
  const step = PLANS[running.goal][running.step - 1]
  const move: Move = moveOfKept(exercises)(row as never) ?? step.work[0].move
  const timed = TIMED.includes(move)
  const block = running.blocks.find((b) => b.move === move)
  const held = useRunningSeconds(set.timer_started_at, set.duration)
  const counting = set.timer_started_at != null
  const target = (timed ? set.target_duration : set.target_reps) ?? 0
  const [checking, setChecking] = useState(false)
  const [leaning, setLeaning] = useState(false)
  // A clock stopped and not yet answered for: the question is still open after the app was closed.
  const stopped = timed && !counting && (set.duration ?? 0) > 0

  // A buzz as the clock reaches what was asked.
  const reached = counting && target > 0 && held >= target
  useEffect(() => { if (reached) haptic.commit() }, [reached])

  const value = timed ? (counting || stopped ? held : 0) : target
  // Practice asks nothing: what was aimed at, or what the clock says, is what was done.
  const practice = !!running.practice
  const decides = !practice && isDeciding(step.test, move, { ...(timed ? { seconds: target } : { reps: target, seconds: set.duration }) })
  const last = running.last[move]?.[setIdx]
  const hint = [
    move === 'lowering' && set.duration ? t('goals.set.slow', { s: set.duration }) : t(timed ? 'goals.set.aimSecs' : 'goals.set.aim', { n: target }),
    last !== undefined ? t('goals.set.last', { n: last }) : null,
    block?.stopWhenSlow ? t('goals.set.single') : null,
    // Short of the limit: not where the set is the test, or a lowering.
    !timed && !practice && !decides && move !== 'lowering' && !block?.stopWhenSlow ? t('goals.set.spare') : null,
  ].filter(Boolean).join(' ')

  const session = () => useWorkoutSession.getState()
  // Nothing safe to lean on: the wall a step further back (steps 2 and 3), or the knees.
  const height = running.goal === 'pushups' && running.step >= 2 && running.step <= 4 && move !== 'knee_pushup' && move !== 'wall_pushup'
  const knees = height ? exercises.knee_pushup : undefined
  const wall = height && running.step <= 3 && setIdx === 0 ? exercises.wall_pushup : undefined
  const notes = [
    done === 0 ? t('goals.set.warm') : null,
    running.goal === 'pullup' && move !== 'row' ? t('goals.set.chair') : null,
  ].filter((n): n is string => !!n)
  const stopHere = () => {
    // The rest of the singles are left out, from the last one back.
    stoppedAt(move, setIdx)
    for (let i = row.sets.length - 1; i >= setIdx; i--) if (!session().session!.exercises[exIdx].sets[i].completed) session().removeSet(exIdx, i)
  }

  return (
    <View className="flex-1">
      <View className="flex-1" aria-hidden={checking || stopped || undefined} importantForAccessibility={checking || stopped ? 'no-hide-descendants' : 'auto'}>
        <SetView resting={rest.active && !rest.done ? {
          clock: <RestStrip big next={0} small={false} overWords={t('goals.set.restOver')} announce={(m) => AccessibilityInfo.announceForAccessibility(m)} />,
          then: t(timed ? 'goals.set.thenSecs' : 'goals.set.then', { n: target }),
          onStart: () => { haptic.commit(); session().clearRest(); if (timed) session().startSetTimer(exIdx, setIdx) },
        } : undefined} move={move} set={setIdx + 1} sets={row.sets.length} done={done} total={total} timed={timed} value={value} running={counting} hint={hint} notes={notes}
          rest={rest.active && rest.done ? <RestStrip next={0} small overWords={t('goals.set.restOver')} announce={(m) => AccessibilityInfo.announceForAccessibility(m)} /> : null}
          extra={(
            <>
              {block?.stopWhenSlow && setIdx > 0 ? <QuietLink title={t('goals.set.stopHere')} onPress={stopHere} /> : null}
              {knees && !counting ? <QuietLink title={t('goals.set.lean')} onPress={() => setLeaning(true)} /> : null}
            </>
          )}
          onStart={() => { haptic.commit(); session().clearRest(); session().startSetTimer(exIdx, setIdx) }}
          onDone={() => {
            haptic.commit()
            if (timed && practice) {
              session().stopSetTimer(exIdx, setIdx)
              tickGoalSet(exIdx, setIdx, move, session().session!.exercises[exIdx].sets[setIdx].duration ?? 0, timed, false)
            } else if (practice) tickGoalSet(exIdx, setIdx, move, target, timed, false)
            else if (timed) {
              // Stopped with nothing on it, the clock simply starts again.
              if (set.timer_started_at != null && elapsedSeconds(set.timer_started_at, set.duration) > 0) session().stopSetTimer(exIdx, setIdx)
            } else setChecking(true)
          }}
          onClose={leave} />
      </View>
      <Sheet open={leaning} onClose={() => setLeaning(false)} labelledBy="goal-lean-title" width="sm">
        <SheetHead titleId="goal-lean-title" title={t('goals.set.lean')} onClose={() => setLeaning(false)} />
        <View className="gap-3 px-[22px] pt-2">
          {wall ? <Button variant="secondary" size="pill" title={t('goals.set.wall')} onPress={() => { setLeaning(false); session().swapExercise(exIdx, wall) }} /> : null}
          {knees ? <Button variant="secondary" size="pill" title={t('goals.set.knees')} onPress={() => { setLeaning(false); kneel(exIdx, move, knees, block?.knees) }} /> : null}
        </View>
      </Sheet>
      {!practice && (checking || stopped) ? (
        <CheckedSheet value={timed ? held : target} timed={timed} last={last} first={done === 0} decides={decides} target={target}
          askSpare={running.goal === 'pushups' && running.step <= 4 && target >= step.work[0].max}
          onDone={(clean, spare) => {
            if (last !== undefined && clean > last) haptic.success()
            else haptic.commit()
            tickGoalSet(exIdx, setIdx, move, clean, timed, spare)
          }} />
      ) : null}
    </View>
  )
}
