// One set a screen: the move, which set, a large figure, a large number or clock, and one button.
import type { ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { fmtClock, useTranslation } from '@lyftr/shared'
import type { Move } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, COMPACT_MAX_FONT_SCALE, Button } from '../ui'
import { GoalPage, QuietLink, TopBar } from './bits'
import { MoveFigure } from './figures'

interface Props {
  move: Move
  set: number
  sets: number
  done: number
  total: number
  timed: boolean
  /** The target; for a running or stopped clock, the seconds. */
  value: number
  running: boolean
  hint: string
  /** One short line by the picture: warm up, or what to check of a chair and a bar. */
  notes?: string[]
  rest?: ReactNode
  /** While a rest runs: its clock takes the number's place, and the button cuts it short. */
  resting?: { clock: ReactNode; then: string; onStart: () => void }
  /** Quiet ways out under the button. */
  extra?: ReactNode
  onStart: () => void
  onDone: () => void
  onClose: () => void
}

export function SetView({ move, set, sets, done, total, timed, value, running, hint, notes, rest, resting, extra, onStart, onDone, onClose }: Props) {
  const { t } = useTranslation()
  const { height, width } = useWindowDimensions()
  // A short phone: the number has to stay above the button.
  const short = height < 700
  const figure = Math.round(Math.max(150, Math.min(330, height - 514, width * 0.85)))
  const starting = timed && !running
  return (
    <GoalPage testID="goal-set" foot={(
      <View>
        <Button size="pill" title={t(resting ? 'goals.set.startNow' : starting ? 'goals.set.start' : 'goals.set.done')} onPress={resting ? resting.onStart : starting ? onStart : onDone} />
      </View>
    )}>
      <TopBar onClose={onClose} done={done} of={total} label={t('goals.set.progress', { n: done, of: total })} />
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 px-5 pb-3 pt-3">
        <AppText variant="display" headingLevel={1} className="shrink text-[32px] leading-[38px]">{t(`goals.move.${move}`)}</AppText>
        <AppText variant="heading" role="none" color="secondary" className="text-[17px] leading-[22px]">{t('goals.set.of', { n: set, of: sets })}</AppText>
      </View>
      <View className="px-5"><MoveFigure move={move} height={figure} named={false} /></View>
      {notes?.map((line) => <AppText key={line} variant="bodySemibold" color="secondary" className="px-5 pt-2 text-center">{line}</AppText>)}
      <View className="flex-1 items-center justify-center px-5 py-2">
        {resting ? (
          <>
            <View className="h-[120px] self-stretch">{resting.clock}</View>
            <AppText variant="bodySemibold" color="secondary" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE * 1.5} className="text-center text-[18px]">{resting.then}</AppText>
          </>
        ) : (
          <>
          {/* A clock is not read out each second: it is named when reached for. */}
          <AppText testID="goal-number" variant="display" role="none" maxFontSizeMultiplier={1.2} className={`text-center ${short ? 'text-[60px] leading-[68px]' : 'text-[88px] leading-[104px]'}`} style={{ fontVariant: ['tabular-nums'] }}
            accessibilityLabel={timed ? fmtClock(value) : `${value} ${t('goals.set.reps')}`}>
            {timed ? fmtClock(value) : String(value)}
          </AppText>
          <AppText variant="bodySemibold" color="secondary" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE * 1.5} className="text-center text-[16px]">{hint}</AppText>
          </>
        )}
        {/* With the words, not in the foot: on a short phone they would push the number out of sight. */}
        {extra ? <View className="items-center pt-2">{extra}</View> : null}
      </View>
      {rest ? <View className="h-[84px] px-5">{rest}</View> : null}
    </GoalPage>
  )
}
