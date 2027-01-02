// Days in a row, one column each: a plate on a training day, an outline on the one to come, a dot
// otherwise. Today's plate drops into its place.
import { useEffect } from 'react'
import { Image, View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated'
import { formatDay } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { SHORT_PAGE } from './Ask'
import { plateColor } from './climbArt'
import { TEAL_BAR, tones } from './colors'
import { PLATE_SHAPE } from './GoalArt'

export type Mark = 'plate' | 'next' | 'free' | 'none'

function Drop({ width, drop }: { width: number; drop: boolean }) {
  const { reduced } = useMotion()
  const moving = drop && !reduced
  const y = useSharedValue(moving ? -90 : 0)
  useEffect(() => {
    if (!moving) return
    y.value = withDelay(350, withSpring(0, { stiffness: 220, damping: 13, mass: 1 }))
    const landed = setTimeout(haptic.commit, 560)
    return () => clearTimeout(landed)
  }, [moving, y])
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return (
    <Animated.View style={style}>
      <Image source={plateColor(1)} resizeMode="contain" style={{ width, height: width * PLATE_SHAPE }} />
    </Animated.View>
  )
}

export function Week({ days, today, label }: { days: readonly { day: string; mark: Mark }[]; today?: string; label: string }) {
  const { isDark, colors } = useTheme()
  const c = tones(isDark)
  const { width, height } = useWindowDimensions()
  const short = height < SHORT_PAGE
  const plate = Math.min(54, (Math.min(width, 460) - 56) / days.length - 2)
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} className={`rounded-[22px] border-2 px-1.5 ${short ? 'py-1.5' : 'py-4'}`} style={{ borderColor: c.edge, backgroundColor: c.card }}>
      <View className="flex-row" {...HIDDEN}>
        {days.map(({ day, mark }) => (
          <View key={day} className={`flex-1 items-center ${short ? '' : 'gap-2'}`}>
            <AppText variant="bodySemibold" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[17px]" style={{ color: day === today ? colors.txPrimary : colors.txSecondary }}>{formatDay(day, 'weekdayNarrow')}</AppText>
            <View className={`items-center justify-center ${short ? 'h-9' : 'h-14'}`}>
              {mark === 'plate' ? <Drop width={plate} drop={day === today} />
                : mark === 'next' ? <View style={{ width: plate, height: plate * PLATE_SHAPE + 4, borderRadius: plate, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.txMuted }} />
                  : <View className="rounded-full" style={mark === 'free' ? { width: 14, height: 14, backgroundColor: TEAL_BAR } : { width: 10, height: 10, backgroundColor: c.edge }} />}
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}
