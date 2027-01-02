// The drawn figures with their list. Picture is expo-image, and the only place that uses it: React Native's
// own Image does not move a WebP on the iPhone. A browser does (Picture.web.tsx). On web all of this is a
// file of its own (useKit.web.ts), so import ExerciseFigure and useFigure instead.
//
// BEFORE UPGRADING EXPO: the moving figures are see-through AVIF loops. From expo-image 59.0.3 the iPhone decodes
// AVIF with Apple's own decoder, which paints the see-through part solid in a loop before iOS 26.5, so the figure
// would stand in a box. Keep the old decoder as docs/guides/dev-setup.md says under "Upgrading Expo".
import { useState } from 'react'
import { View, type DimensionValue } from 'react-native'
import { useMotion } from '../../lib/useMotion'
import { useInFront } from '../../lib/useInFront'
import { MotionButton } from '../workouts/MotionButton'
import { Picture } from './Picture'
import { picturesOf, type FigureName } from './figureFor'

export { figureFor } from './figureFor'
export { bodyMuscles, bodyParts } from './bodyMuscles'
export { BodyCloseUp, BodyFigures, BodySide } from './BodyPicture'

export interface StillProps { name: FigureName; size: number; onError?: () => void }
/** The still for a list. It never moves, so a long list only holds small pictures. */
export function FigureStill({ name, size, onError }: StillProps) {
  return (
    <Picture testID="exercise-figure" source={picturesOf(name).row} recyclingKey={name} autoplay={false} contentFit="contain" onError={onError}
      style={{ width: size, height: size }} />
  )
}

export interface MovingProps {
  name: FigureName
  height?: DimensionValue
  onError?: () => void
  /** Said by a screen reader. Without it the figure is decoration. */
  label?: string
  /** The whole picture pauses it. */
  button?: boolean
}

const FIT = { contentFit: 'contain', placeholderContentFit: 'contain' } as const
const IMAGE = 'image' as const

/** The figure at full size, moving. It stands still while its screen is not seen, with Reduce Motion,
 *  and, where it has the button, once it is pressed. */
export function MovingFigure({ name, height = '100%', onError, label, button }: MovingProps) {
  const { reduced } = useMotion()
  const inFront = useInFront()
  const [paused, setPaused] = useState(false)
  const { still, moving } = picturesOf(name)
  const playing = !!moving && !reduced && !paused && inFront
  return (
    <View style={{ width: '100%', height }}>
      <Picture testID="exercise-figure" source={playing ? moving : still} placeholder={still}
        {...FIT} onError={onError} style={{ width: '100%', height: '100%' }}
        {...(label ? { accessible: true, accessibilityRole: IMAGE, accessibilityLabel: label } : { accessible: false })} />
      {button && moving && !reduced ? <MotionButton paused={paused} onPress={() => setPaused((v) => !v)} /> : null}
    </View>
  )
}
