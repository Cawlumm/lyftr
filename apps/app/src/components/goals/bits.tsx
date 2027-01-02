// The pieces the goal screens share: the page, its top bar, the quiet link and the figure to count up.
import { useEffect, useState, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from '@lyftr/shared'
import { AppText, interactive } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { X } from '../ui/icons'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { TEAL_BAR, tones } from './colors'

/** A full screen with one column, a foot that stays down, and a scroll when large text asks for it. */
export function GoalPage({ children, foot, color, testID }: { children: ReactNode; foot?: ReactNode; color?: string; testID?: string }) {
  const { top, bottom } = useSafeAreaInsets()
  const { colors } = useTheme()
  return (
    <View testID={testID} className="flex-1" style={{ backgroundColor: color ?? colors.base }}>
      <View role={Platform.OS === 'web' ? 'main' : undefined} className="w-full max-w-[460px] flex-1 self-center" style={{ paddingTop: Math.max(top, 12) }}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          {children}
        </ScrollView>
        {foot ? <View className="px-5 pt-2" style={{ paddingBottom: Math.max(bottom + 8, 20) }}>{foot}</View> : null}
      </View>
    </View>
  )
}

export function CloseButton({ onPress, label, color }: { onPress: () => void; label?: string; color?: string }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? t('goals.close')} onPress={onPress}
      className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}>
      <Icon icon={X} size={26} color={color ?? colors.txMuted} strokeWidth={2.8} />
    </Pressable>
  )
}

export function ProgressBar({ done, of }: { done: number; of: number }) {
  const { isDark } = useTheme()
  const share = of > 0 ? Math.min(1, done / of) : 0
  return (
    <View className="h-4 overflow-hidden rounded-full" style={{ backgroundColor: tones(isDark).track }} {...HIDDEN}>
      <View className="absolute bottom-0 left-0 top-0 overflow-hidden rounded-full" style={{ width: `${Math.max(share * 100, 6)}%`, backgroundColor: TEAL_BAR }}>
        <View className="absolute left-2.5 right-2.5 top-1 h-1 rounded-sm bg-white/40" />
      </View>
    </View>
  )
}

/** The way out on the left and how far this is. */
export function TopBar({ onClose, done, of, label }: { onClose: () => void; done: number; of: number; label: string }) {
  return (
    <View className="min-h-11 flex-row items-center gap-3 pl-2.5 pr-6">
      <CloseButton onPress={onClose} />
      <View className="flex-1" accessible accessibilityRole="progressbar" accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: of, now: done }} {...(Platform.OS === 'web' ? { 'aria-valuemin': 0, 'aria-valuemax': of, 'aria-valuenow': done } : {})}>
        <ProgressBar done={done} of={of} />
      </View>
    </View>
  )
}

export function QuietLink({ title, onPress, color, underline = true }: { title: string; onPress: () => void; color?: string; underline?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      className={`min-h-11 min-w-11 items-center justify-center self-center px-3 active:opacity-60 ${interactive('hover:opacity-70')}`}>
      <AppText variant="bodySemibold" color="secondary" className={`text-center ${underline ? 'underline' : ''}`} style={color ? { color } : undefined}>{title}</AppText>
    </Pressable>
  )
}

/** A number that runs up to its value once. Still under reduced motion. */
export function useCountUp(to: number, ms = 450): number {
  const { reduced } = useMotion()
  const [at, setAt] = useState(reduced ? to : 0)
  useEffect(() => {
    if (reduced) { setAt(to); return }
    const began = Date.now()
    const id = setInterval(() => {
      const share = Math.min(1, (Date.now() - began) / ms)
      setAt(Math.round(to * (1 - (1 - share) ** 3)))
      if (share === 1) clearInterval(id)
    }, 30)
    return () => clearInterval(id)
  }, [to, ms, reduced])
  return at
}
