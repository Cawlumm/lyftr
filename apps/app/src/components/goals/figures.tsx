// The figure for a move of the goal plans. Where its picture does not come, the space stays calm with
// the move's name and how it is done.
import { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import type { Move } from '@lyftr/shared/src/pro/goals/plans'
import { AppText } from '../ui'
import { useSettingsStore } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { MovingFigure } from '../figures/ExerciseFigure'
import type { FigureName } from '../figures/figureFor'
import { tones } from './colors'
import { howText } from './words'

const FIGURE: Record<Move, FigureName> = {
  wall_pushup: 'wall_pushup', counter_pushup: 'counter_pushup', sofa_pushup: 'sofa_pushup', bench_pushup: 'bench_pushup',
  low_step_pushup: 'low_step_pushup', knee_pushup: 'knee_pushup', floor_pushup: 'pushups',
  feet_hang: 'feet_hang', hang: 'hang', scap_pull: 'scap_pull', row: 'inverted-row', top_hold: 'top_hold',
  lowering: 'lowering', assisted_pullup: 'assisted_pullup', pullup: 'pullups',
}

/** Takes the room it is given; the words stay whole however small that is. */
export function MoveFigure({ move, height, named = true }: {
  move: Move
  height: number
  /** false where the page's title already names the move. */
  named?: boolean
}) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const how = howText(t, move, unit)
  const [failed, setFailed] = useState<Move>()
  const shown = failed !== move
  return (
    <View className="items-center justify-center overflow-hidden rounded-[28px]" style={{ minHeight: shown ? height : Math.min(height, 120), backgroundColor: tones(isDark).figure }}>
      {shown ? (
        <View testID={`figure-${move}`} style={{ width: '100%', height }}>
          <MovingFigure name={FIGURE[move]} height={height} label={`${t(`goals.move.${move}`)}. ${how}`} onError={() => setFailed(move)} />
        </View>
      ) : (
        <View className="items-center gap-2 px-6 py-6">
          {named ? <AppText variant="heading" role="none" className="text-center text-[24px] leading-[30px]">{t(`goals.move.${move}`)}</AppText> : null}
          <AppText variant="body" color="secondary" className="text-center">{how}</AppText>
        </View>
      )}
    </View>
  )
}
