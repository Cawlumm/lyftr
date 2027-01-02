import { Pressable, StyleSheet, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Pause, Play } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { MOTION_SKY } from '../ui/objects/hues'

/** Stops and starts a figure. The whole picture is the target. */
export function MotionButton({ paused, onPress }: { paused: boolean; onPress: () => void }) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const Icon = paused ? Play : Pause
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(paused ? 'exercises.motion.play' : 'exercises.motion.pause')}
      style={StyleSheet.absoluteFill} className={interactive('', { inset: true })}>
      <View className="absolute bottom-3 right-3 h-9 min-w-9 items-center justify-center rounded-full px-2" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : MOTION_SKY.light.badge }}>
        <Icon size={14} color={colors.txPrimary} />
      </View>
    </Pressable>
  )
}
