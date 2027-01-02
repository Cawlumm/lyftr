import { useEffect } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeInUp, FadeOutDown } from 'react-native-reanimated'
import { X, ChevronRight } from './icons'
import type { LucideIcon } from './icons'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { useMotion } from '../../lib/useMotion'
import { DURATION } from '../../theme/motion'
import { AppText } from './Typography'
import { TOAST } from './objects/hues'
import { interactive, TOUCH_MIN } from './interaction'
import { useTabBarInset } from '../shell/barLayout'

export type ToastVariant = 'default' | 'success' | 'brand' | 'warning' | 'error'

interface Props {
  title: string
  description?: string
  icon?: LucideIcon
  variant?: ToastVariant
  /** When set, the body is tappable (a chevron affordance is shown). */
  onPress?: () => void
  onDismiss: () => void
  /** One text action beside the close button (e.g. Undo). Pressing it also dismisses the toast. */
  action?: { label: string; onPress: () => void }
  /** Auto-dismiss delay; pass 0 to keep it until dismissed. Default 4s, 10s with an action so
   *  there is time to reach it. */
  autoDismissMs?: number
  /** What stands at the foot of the page, which the toast stays clear of. */
  above?: number
  /** Extra classes on the absolute wrapper (e.g. to raise the dock point). */
  className?: string
}

// A dismissible floating toast — the app's shared transient notification, mirror of
// web ui/Toast. No portal needed on RN: render it as the LAST child of the screen
// root and the absolute wrapper docks it just above the tab bar (screen content is
// laid out above the bar, so bottom-3 clears it without a height constant).
export function Toast({
  title,
  description,
  icon: Icon,
  variant = 'default',
  onPress,
  onDismiss,
  action,
  autoDismissMs = action ? 10000 : 4000,
  above = 0,
  className = '',
}: Props) {
  const { t } = useTranslation()
  const { brand, isDark } = useTheme()
  const { duration } = useMotion()
  const barInset = useTabBarInset()

  // Armed once on mount — parent re-renders must not extend the window (0 disables).
  useEffect(() => {
    if (!autoDismissMs) return
    const id = setTimeout(onDismiss, autoDismissMs)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The pill is dark in both themes, so the icon takes the soft shades.
  const ICON_COLOR: Record<ToastVariant, string> = {
    default: TOAST.quiet,
    success: brand.successSoft,
    brand: TOAST.act,
    warning: brand.warningSoft,
    error: brand.errorSoft,
  }

  const body = (
    <>
      {Icon && (
        <Icon size={18} color={ICON_COLOR[variant]} />
      )}
      <View className="flex-1">
        <AppText variant="bodySemibold" numberOfLines={3} style={{ color: TOAST.ink }}>{title}</AppText>
        {description ? (
          <AppText variant="caption" numberOfLines={4} style={{ color: TOAST.quiet }}>
            {description}
          </AppText>
        ) : null}
      </View>
      {onPress && <ChevronRight size={16} color={TOAST.quiet} />}
    </>
  )

  return (
    // The place is a plain View's: on the web an animated one takes no classes, and the toast sat in
    // the page and pushed it. Above the floating bar, where the page has one under it.
    <View style={{ marginBottom: barInset + above, pointerEvents: 'box-none' }} className={`absolute bottom-3 left-3 right-3 z-50 ${className}`}>
    <Animated.View
      entering={FadeInUp.duration(duration(DURATION.base))}
      exiting={FadeOutDown.duration(duration(DURATION.fast))}
      accessibilityRole="alert"
    >
      <View className="min-h-14 flex-row items-center gap-3 rounded-3xl py-2 pl-5 pr-3 shadow-lg" style={{ backgroundColor: isDark ? TOAST.dark : TOAST.light }}>
        {onPress ? (
          <Pressable onPress={onPress} accessibilityRole="button" className="flex-row items-center gap-3 flex-1 active:scale-95">
            {body}
          </Pressable>
        ) : (
          <View className="flex-row items-center gap-3 flex-1">{body}</View>
        )}
        {action ? (
          <Pressable
            onPress={() => { action.onPress(); onDismiss() }}
            accessibilityRole="button"
            style={{ minHeight: TOUCH_MIN }}
            className={`shrink-0 justify-center rounded-full px-3 active:opacity-60 ${interactive('hover:opacity-80')}`}
          >
            <AppText variant="bodySemibold" className="font-sans-bold" style={{ color: TOAST.act }}>{action.label}</AppText>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={t('common.dismiss')}
          hitSlop={8}
          className="shrink-0 p-1.5 -m-1.5 active:opacity-60"
        >
          <X size={16} color={TOAST.quiet} />
        </Pressable>
      </View>
    </Animated.View>
    </View>
  )
}
