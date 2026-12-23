import { Platform } from 'react-native'
import * as Haptics from 'expo-haptics'

// The one place new code reaches expo-haptics: a name per moment, a no-op on web, and a
// rejected call (a device without a motor, a disabled setting) swallowed because nothing is
// shown for it.
const fire = (run: () => Promise<void>) => () => {
  if (Platform.OS === 'web') return
  run().catch(() => {})
}

export const haptic = {
  /** A choice changed (segment, day, meal, chart point). */
  select: fire(() => Haptics.selectionAsync()),
  /** A light touch: steppers, sheet buttons. */
  tap: fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** A deliberate act: a set done, a workout started. */
  commit: fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  /** Saved, finished or logged. */
  success: fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Rest is over: twice, and harder than a tap, for a phone that is not being looked at. */
  restOver: fire(async () => {
    const heavy = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    await heavy()
    await new Promise((next) => setTimeout(next, 180))
    await heavy()
  }),
  warning: fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
}
