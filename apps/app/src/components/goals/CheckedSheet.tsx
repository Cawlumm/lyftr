// After each set: the number, against last time, and whether all of it was clean. It rises over the
// set; the mascot jumps only for a better number.
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Platform, Pressable, ScrollView, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from '@lyftr/shared'
import { AppText, interactive, Button } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { Check, Minus, Plus } from '../ui/icons'
import { webToggle } from '../ui/interaction'
import { useMotion } from '../../lib/useMotion'
import { useNarrow } from '../../lib/useNarrow'
import { useTheme } from '../../theme/useTheme'
import { useCountUp } from './bits'
import { tones } from './colors'
import { GearedMascot, useWorn } from './gear'

const DIALOG = 'dialog' as const

interface Props {
  value: number
  timed: boolean
  /** The same set last time; absent the first time. */
  last?: number
  /** The first set of the session. */
  first?: boolean
  /** It decides a test: the question names the number. */
  decides: boolean
  target: number
  /** At the top of the range: may also say there were four left. */
  askSpare: boolean
  onDone: (clean: number, spare: boolean) => void
}

export function CheckedSheet({ value, timed, last, first, decides, target, askSpare, onDone }: Props) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const { reduced } = useMotion()
  const { bottom } = useSafeAreaInsets()
  const worn = useWorn()
  // Beside him a long word ("repeticiones") has to fit on its line.
  const narrow = useNarrow()
  const c = tones(isDark)
  const [fixing, setFixing] = useState<number | null>(null)
  const [spare, setSpare] = useState(false)
  const better = last !== undefined && value > last
  const shown = useCountUp(value)
  const title = t(timed ? 'goals.check.secs' : 'goals.check.reps', { count: value })
  const against = last === undefined ? t(first ? 'goals.check.first' : 'goals.check.nice')
    : value > last ? t('goals.check.more', { count: value - last })
      : value === last ? t('goals.check.same') : t('goals.check.fewer', { count: last - value })
  const question = decides
    ? t(timed ? 'goals.check.cleanAllSecs' : 'goals.check.cleanAll', { n: Math.max(value, target) })
    : t('goals.check.clean')

  const y = useSharedValue(reduced ? 0 : 420)
  const hop = useSharedValue(0)
  useEffect(() => {
    y.value = withTiming(0, { duration: reduced ? 0 : 240, easing: Easing.out(Easing.cubic) })
    if (better && !reduced) hop.value = withSequence(withTiming(0, { duration: 160 }), withTiming(-34, { duration: 210, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 210, easing: Easing.in(Easing.quad) }))
    AccessibilityInfo.announceForAccessibility(`${title} ${against} ${question}`)
    // Once, as it rises.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const rising = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  const jumping = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }] }))

  const stepper = (label: string, icon: typeof Plus, to: number, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={off} accessibilityState={{ disabled: off }} onPress={() => setFixing(to)}
      className={`h-14 w-14 items-center justify-center rounded-2xl active:opacity-60 ${off ? 'opacity-30' : ''} ${interactive('hover:opacity-80', { disabled: off })}`} style={{ backgroundColor: c.card }}>
      <Icon icon={icon} size={24} color={colors.txPrimary} strokeWidth={3} />
    </Pressable>
  )

  return (
    <View testID="goal-checked" className="absolute bottom-0 left-0 right-0 top-0 justify-end" style={{ backgroundColor: 'rgba(6,10,20,0.18)' }} accessibilityViewIsModal
      {...(Platform.OS === 'web' ? { role: DIALOG, 'aria-modal': true, 'aria-label': title } : {})}>
      <Animated.View style={[{ maxHeight: '100%', width: '100%', maxWidth: 460, alignSelf: 'center' }, rising]}>
        <View pointerEvents="none" className="z-10 items-end pr-3" style={{ marginBottom: -64 }} {...HIDDEN}>
          <Animated.View style={jumping}>
            <GearedMascot pose={better ? 'mascotJump' : 'mascotBuddy'} size={130} worn={worn} />
          </Animated.View>
        </View>
        <ScrollView bounces={false} className="rounded-t-[32px]" style={{ backgroundColor: c.mint, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: Math.max(bottom + 12, 28), gap: 12 }}>
          {fixing === null ? (
            <>
              <View className="gap-1.5 pr-28">
                <AppText variant="display" headingLevel={2} className={narrow ? 'text-[28px] leading-[34px]' : 'text-[34px] leading-[41px]'} accessibilityLabel={title} style={{ color: c.mintInk }}>
                  {t(timed ? 'goals.check.secs' : 'goals.check.reps', { count: shown })}
                </AppText>
                <AppText variant="bodySemibold" className="text-[16px] leading-[22px]" style={{ color: c.mintInk }}>{`${against} ${question}`}</AppText>
              </View>
              {askSpare ? (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: spare }} {...webToggle(spare, () => setSpare(!spare))} onPress={() => setSpare(!spare)}
                  className="min-h-11 flex-row items-center gap-3 active:opacity-70">
                  <View className="h-7 w-7 items-center justify-center rounded-lg border-2" style={{ borderColor: c.mintInk, backgroundColor: spare ? c.mintInk : 'transparent' }} {...HIDDEN}>
                    {spare ? <Icon icon={Check} size={18} color={c.mint} strokeWidth={4} /> : null}
                  </View>
                  <AppText variant="bodySemibold" className="min-w-0 flex-1" style={{ color: c.mintInk }}>{t('goals.check.spare')}</AppText>
                </Pressable>
              ) : <View className="h-6" />}
              <Button size="pill" title={t('goals.check.yes')} onPress={() => onDone(value, spare)} />
              <Button variant="secondary" size="pill" title={t('goals.check.no')} onPress={() => setFixing(Math.max(0, value - 1))} />
            </>
          ) : (
            <>
              <AppText variant="display" headingLevel={2} className="pr-28 text-[26px] leading-[32px]" style={{ color: c.mintInk }}>{t(timed ? 'goals.check.howLong' : 'goals.check.howMany')}</AppText>
              <View className="flex-row items-center justify-center gap-6 py-4">
                {stepper(t('goals.check.less'), Minus, fixing - 1, fixing <= 0)}
                <AppText variant="display" role="none" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.4} className="min-w-[110px] text-center text-[64px] leading-[76px]" style={{ color: c.mintInk }}>{String(fixing)}</AppText>
                {stepper(t('goals.check.moreOne'), Plus, fixing + 1, fixing >= value - 1)}
              </View>
              <Button size="pill" title={fixing === 0 ? t('goals.check.none') : t('goals.check.save')} onPress={() => onDone(fixing, false)} />
              <Button variant="secondary" size="pill" title={t('common.goBack')} onPress={() => setFixing(null)} />
            </>
          )}
        </ScrollView>
      </Animated.View>
    </View>
  )
}
