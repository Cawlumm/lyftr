// Trying to start a later step: one short proof. Passed, the climb moves there; not yet, nothing
// moves. Either way the try is kept: it was today's first set.
import { useTranslation } from '@lyftr/shared'
import type { Jump as Try } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, type Goal } from '@lyftr/shared/src/pro/goals/plans'
import { haptic } from '../../lib/haptics'
import { Answers, Page } from './Ask'
import { MoveFigure } from './figures'
import { addTry } from './store'
import { stepName } from './words'

export function Jump({ goal, jump, onClose }: { goal: Goal; jump: Try; onClose: () => void }) {
  const { t } = useTranslation()
  const { proof } = jump
  const move = proof.ask === 'five' ? PLANS.pushups[proof.level - 1].work[0].move : proof.ask === 'hang_seconds' ? 'hang' : 'top_hold'
  const say = proof.ask === 'five' ? t('goals.start.five') : t(proof.ask === 'hang_seconds' ? 'goals.jump.hang' : 'goals.jump.hold', { n: proof.atLeast })
  return (
    <Page pose="mascotLens" title={say} subtitle={t('goals.jump.sub', { name: stepName(t, goal, jump.step) })} onBack={onClose}>
      <MoveFigure move={move} height={200} />
      <Answers<boolean> label={say}
        answers={[{ value: true, label: t('goals.start.yes') }, { value: false, label: t('goals.start.notYet') }]}
        onPick={(passed) => {
          if (passed) haptic.success()
          addTry(goal, jump.step, passed)
          onClose()
        }} />
    </Page>
  )
}
