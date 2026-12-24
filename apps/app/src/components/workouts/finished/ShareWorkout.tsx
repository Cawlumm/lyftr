import { useState } from 'react'
import { Platform } from 'react-native'
import { Asset } from 'expo-asset'
import { Image as SvgImage, G, Rect, Text as SvgText } from 'react-native-svg'
import { shortExerciseName, displayWeight, formatNumber, useTranslation } from '@lyftr/shared'
import { ShareImageSheet } from '../../share/ShareImageSheet'
import { SHARE_FONT } from '../../share/fonts'
import { Card, CARD_W } from '../../progress/ShareCards'
import { sleeveShapes } from '../../progress/liftLayout'
import { useTheme } from '../../../theme/useTheme'

const HEIGHT = 250
const BAR_H = 62
// The plates take the size they are given.
const STRETCH = 'none'

// A workout as its bar, to send: no name of anyone, and the weights only when asked.
export function ShareWorkout({ open, onClose, name, line, groups, best, unit }: {
  open: boolean
  onClose: () => void
  name: string
  /** Sets, length and bests, without a weight. */
  line: string
  groups: number[]
  best?: { name: string; weight: number; reps: number }
  unit: string
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [weights, setWeights] = useState(true)
  const lifted = best ? (weights && unit && best.weight > 0
    ? `${shortExerciseName(best.name)} ${formatNumber(displayWeight(best.weight, unit))} ${unit} × ${best.reps}`
    : shortExerciseName(best.name)) : ''
  const shapes = sleeveShapes(groups, CARD_W, 90, 0, BAR_H)

  return (
    <ShareImageSheet
      open={open}
      onClose={onClose}
      preview={{ width: 280, height: (280 * HEIGHT) / CARD_W }}
      version={`${name}:${line}:${lifted}:${groups.join('.')}`}
      info={{ kind: 'workout', width: CARD_W * 3, height: HEIGHT * 3 }}
      words={{
        title: t('workouts.page.share'), alt: [name, line, lifted].filter(Boolean).join(', '),
        save: t('workouts.page.saveImage'), share: t('workouts.page.shareImage'), failed: t('workouts.page.shareFailed'),
      }}
      option={{ label: t('workouts.page.showWeights'), value: weights, onChange: setWeights }}
    >
      <Card height={HEIGHT} title={name}>
        <SvgText x={20} y={66} fontFamily={SHARE_FONT.body} fontSize={14} fill={colors.txSecondary}>{line}</SvgText>
        <G y={92}>
          {shapes.map((s, i) => ('image' in s
            ? <SvgImage key={i} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio={STRETCH} href={(Platform.OS === 'web' ? Asset.fromModule(s.image).uri : s.image) as number} />
            : <Rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r ?? 0} fill="url(#tr-bar)" />))}
        </G>
        {lifted ? <SvgText x={20} y={92 + BAR_H + 32} fontFamily={SHARE_FONT.body} fontSize={15} fill={colors.txPrimary}>{lifted}</SvgText> : null}
      </Card>
    </ShareImageSheet>
  )
}
