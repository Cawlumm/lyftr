import { useEffect, useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { GYM_MOMENT } from '../../../theme/lyftrMotion'
import { FACE } from './art'
import { BestBuddy } from './BestBuddy'

const M = GYM_MOMENT.best
const SIZE = 360

/** `over` stands above the hub and `under` below it, as the set's numbers do on the plate. */
export interface Best { over: string; under?: string; was: string }

// Twelve threads off the four corners, where no text is.
function Thread({ n }: { n: number }) {
  const { accent, colors } = useTheme()
  const out = useSharedValue(0)
  useEffect(() => { out.value = withDelay(M.turnMs, withTiming(1, { duration: M.threadMs })) }, [out])
  const angle = 45 + Math.floor(n / 3) * 90 + ((n % 3) - 1) * 14
  const style = useAnimatedStyle(() => ({
    opacity: out.value === 0 ? 0 : 1 - out.value,
    transform: [{ rotate: `${angle}deg` }, { translateY: -(SIZE / 2 - 4 + M.threadPx * out.value) }],
  }))
  return <Animated.View style={[{ position: 'absolute', left: SIZE / 2 - 2, top: SIZE / 2 - 7, width: 4, height: 14, borderRadius: 2, backgroundColor: n % 2 ? accent : colors.txMuted }, style]} />
}

/** A new best, over the plate for about a second: the set is logged and the next one is ready under it. */
export function BestMoment({ best, less, onDone }: { best: Best; less: boolean; onDone: () => void }) {
  const { t } = useTranslation()
  const [room, setRoom] = useState({ width: SIZE, height: SIZE })
  const scale = Math.max(0.55, Math.min(1, (room.width + 8) / SIZE, (room.height + 10) / SIZE))
  const turn = useSharedValue(less ? 1 : 0)
  const size = useSharedValue(less ? 1 : M.from)
  const fly = useSharedValue(0)
  useEffect(() => {
    if (!less) {
      turn.value = withTiming(1, { duration: M.turnMs })
      size.value = withSequence(withTiming(M.from, { duration: M.turnMs }), withSpring(1, M.bounce))
      fly.value = withDelay(M.holdMs, withTiming(1, { duration: M.flyMs }))
    }
    const end = setTimeout(onDone, less ? M.holdMs : M.holdMs + M.flyMs)
    return () => clearTimeout(end)
    // Once for the moment it was made for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({
    opacity: 1 - 0.7 * fly.value,
    transform: [
      { translateY: -M.flyPx * fly.value },
      { scale: scale * size.value * (1 - (1 - M.flyScale) * fly.value) },
      { scaleX: Math.max(0.02, turn.value) },
    ],
  }), [scale])
  const center = { position: 'absolute' as const, left: 0, right: 0, textAlign: 'center' as const, color: PLATE.onFelt, fontVariant: ['tabular-nums' as const] }
  return (
    <View
      testID="gym-best-moment"
      pointerEvents="box-none"
      onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      // Said by the announcement of the set; the plate is for the eye.
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      {less ? null : <BestBuddy />}
      <Animated.View style={[{ width: SIZE, height: SIZE, position: 'absolute' }, style]}>
        {less ? null : Array.from({ length: M.threads }, (_, n) => <Thread key={n} n={n} />)}
        <Pressable onPress={onDone} accessible={false} className="bg-surface-base" style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2 }}>
          <Image testID="gym-plate-best" source={FACE.four.cream} style={{ position: 'absolute', width: SIZE, height: SIZE }} />
          <Text maxFontSizeMultiplier={1} className="font-sans-bold" style={[center, { top: 46, fontSize: 19 }]}>{t('gym.best.title')}</Text>
          <Text maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit className="font-display" style={[center, { top: 76, fontSize: 62, left: 50, right: 50 }]}>{best.over}</Text>
          {best.under ? <Text maxFontSizeMultiplier={1} numberOfLines={1} className="font-display" style={[center, { top: 196, fontSize: 52 }]}>{best.under}</Text> : null}
          <Text maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit className="font-sans-semibold" style={[center, { top: 262, fontSize: 18, left: 60, right: 60 }]}>{best.was}</Text>
        </Pressable>
      </Animated.View>
    </View>
  )
}
