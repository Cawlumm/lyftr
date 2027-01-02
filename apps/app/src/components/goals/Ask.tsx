// One question a page: the mascot at the side asks it in a bubble, the answers stand close under it,
// he hops when one is taken and the next page slides in. The top bar and the foot are onboarding's.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import Animated, { Easing, FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import type { FooterProps } from '../onboarding/OnboardingFooter'
import { OnboardingHeader } from '../onboarding/OnboardingHeader'
import { useHardwareBack } from '../onboarding/useHardwareBack'
import { AppText, interactive, Button } from '../ui'
import type { MascotPose } from '../ui/brand'
import { ChoiceGroup } from '../ui/choice'
import { ContentColumn } from '../ui/ContentColumn'
import { webToggle } from '../ui/interaction'
import { SafePage } from '../ui/SafePage'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { ProgressBar, QuietLink } from './bits'
import { tones, VIOLET } from './colors'
import { GearedMascot, useWorn } from './gear'

/** Under this height a page draws itself tighter, so that less of it has to be scrolled to. */
export const SHORT_PAGE = 640
/** How long his hop takes before the answer moves the page on. */
const HOP_MS = 260
const SLIDE_MS = 220
const LIP = 6
/** Skip's room is kept where there is none, so the bar is one length from page to page. */
const SKIP_ROOM = 62

type React = (run: () => void) => void
const Reaction = createContext<React>((run) => run())

/** Him, hopping once each time `hop` goes up. */
export function Hop({ pose, size, hop = 0 }: { pose: MascotPose; size: number; hop?: number }) {
  const worn = useWorn()
  const { reduced } = useMotion()
  const up = useSharedValue(0)
  useEffect(() => {
    if (!hop || reduced) return
    up.value = withSequence(withTiming(-size * 0.14, { duration: HOP_MS / 2, easing: Easing.out(Easing.quad) }), withSpring(0, { stiffness: 320, damping: 14, mass: 1 }))
  }, [hop, reduced, size, up])
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: up.value }] }))
  return (
    <Animated.View style={style}>
      <GearedMascot pose={pose} size={size} worn={worn} />
    </Animated.View>
  )
}

export interface PageProps extends FooterProps {
  title: string
  subtitle?: string
  /** He asks: the title is his, in a bubble at his side. Without a pose the title stands alone. */
  pose?: MascotPose
  /** Tells two pages with the same title apart. */
  turn?: string | number
  /** Where this page stands; none for a page outside the count. */
  step?: number
  total?: number
  onBack?: () => void
  onSkip?: () => void
  children?: ReactNode
}

export function Page({ title, subtitle, pose, turn, step, total = 1, onBack, onSkip, children, cta, others, error, onRetry }: PageProps) {
  useHardwareBack(onBack)
  const { t } = useTranslation()
  const { reduced } = useMotion()
  const { width, height, fontScale } = useWindowDimensions()
  const short = height < SHORT_PAGE
  const { isDark } = useTheme()
  const c = tones(isDark)
  const page = `${title}:${turn ?? ''}`

  const [hop, setHop] = useState(0)
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined)
  // A page left, by Back too, drops the answer that was still on its way.
  useEffect(() => () => clearTimeout(wait.current), [page])
  const react = useCallback<React>((run) => {
    clearTimeout(wait.current)
    setHop((n) => n + 1)
    if (reduced) run()
    else wait.current = setTimeout(run, HOP_MS)
  }, [reduced])

  // The new question is said: the button that was tapped has gone from under the finger.
  const said = useRef(page)
  useEffect(() => {
    if (said.current === page) return
    said.current = page
    if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(title)
  }, [page, title])
  // Back slides in from the other side.
  const last = useRef(step ?? 0)
  const backwards = (step ?? 0) < last.current
  useEffect(() => { last.current = step ?? 0 }, [step])

  const stacked = fontScale > 1.5
  const size = short ? 84 : width < 340 ? 104 : 128
  // With him on it a page starts at one height, whatever stands under: he does not move between questions.
  const top = short ? 4 : height < 760 ? 24 : 64
  return (
    <SafePage className="bg-surface-base">
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <OnboardingHeader step={step} total={total} onBack={onBack} onSkip={onSkip} skipRoom={SKIP_ROOM} bar={step === undefined ? undefined : <ProgressBar done={step} of={total} />} />
        <Animated.View key={page} style={{ flex: 1 }} entering={(backwards ? FadeInLeft : FadeInRight).duration(SLIDE_MS)}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: pose ? 'flex-start' : 'center', gap: short ? 12 : 20, paddingTop: pose ? top : short ? 4 : 16, paddingBottom: short ? 4 : 16 }}>
            {pose ? (
              <View className={stacked ? 'items-center gap-3' : 'flex-row items-start gap-3'}>
                <View style={{ marginLeft: stacked ? 0 : -8 }}><Hop pose={pose} size={size} hop={hop} /></View>
                <View className={`rounded-[20px] border-2 px-4 py-3 ${stacked ? 'self-stretch' : 'flex-1'}`} style={{ borderColor: c.edge, backgroundColor: c.card }}>
                  <AppText variant="heading" headingLevel={1} className="text-[21px] leading-[27px]">{title}</AppText>
                  {subtitle ? <AppText variant="body" color="secondary" className="pt-1">{subtitle}</AppText> : null}
                </View>
              </View>
            ) : (
              <View className="gap-2">
                <AppText variant="title" headingLevel={1} className="text-center text-[30px] leading-[37px]">{title}</AppText>
                {subtitle ? <AppText variant="body" color="secondary" className="text-center">{subtitle}</AppText> : null}
              </View>
            )}
            <Reaction.Provider value={react}>{children}</Reaction.Provider>
          </ScrollView>
        </Animated.View>
        {cta || others?.length || error ? (
          <View className="gap-1 pb-3 pt-2">
            {error ? <AppText variant="bodySemibold" color="error" role="alert" className="text-center">{error}</AppText> : null}
            {error && onRetry ? <QuietLink title={t('common.tryAgain')} onPress={onRetry} /> : null}
            {cta ? <Button size="pill" title={cta.label} disabled={cta.disabled} loading={!!cta.busy} loadingTitle={cta.label} onPress={cta.onPress} /> : null}
            {others?.map((o) => <QuietLink key={o.label} title={o.label} onPress={o.onPress} underline={false} />)}
          </View>
        ) : null}
      </ContentColumn>
    </SafePage>
  )
}

export interface Answer<T> { value: T; label: string; detail?: string; picture?: ReactNode }

/** Short answers that fit two to a row. */
const SHORT = 22

function Option({ label, detail, picture, selected, onPress }: { label: string; detail?: string; picture?: ReactNode; selected: boolean; onPress: () => void }) {
  const { isDark, colors } = useTheme()
  const c = tones(isDark)
  const short = useWindowDimensions().height < SHORT_PAGE
  const edge = selected ? VIOLET : c.edge
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={detail ? `${label}. ${detail}` : label} accessibilityState={{ checked: selected, selected }}
      onPress={onPress} {...webToggle(selected, onPress)} className={`grow ${interactive('hover:opacity-90')}`}>
      {({ pressed }) => (
        <View className={`grow items-center justify-center rounded-[20px] border-2 px-3 ${short ? 'py-2' : 'py-3.5'}`}
          style={{ minHeight: short ? 56 : 72, backgroundColor: selected ? c.pick : c.card, borderColor: edge, borderBottomWidth: pressed ? 3 : LIP, marginTop: pressed ? LIP - 3 : 0 }}>
          {picture ? <View className={`items-center justify-center ${short ? 'pb-1' : 'pb-3 pt-1'}`} style={{ minHeight: short ? 56 : 76 }}>{picture}</View> : null}
          <AppText variant="heading" role="none" className="text-center text-[19px] leading-[24px]" style={{ color: selected ? c.pickInk : colors.txPrimary }}>{label}</AppText>
          {detail ? <AppText variant="caption" className="pt-0.5 text-center text-[14px]">{detail}</AppText> : null}
        </View>
      )}
    </Pressable>
  )
}

export function Answers<T>({ label, answers, value, stay, onPick }: {
  label: string; answers: readonly Answer<T>[]; value?: T | null
  /** The pick stays on this page, so nothing waits for him to land. */
  stay?: boolean
  onPick: (value: T) => void
}) {
  const react = useContext(Reaction)
  const { width, fontScale } = useWindowDimensions()
  const [taken, setTaken] = useState<{ value: T } | null>(null)
  const chosen = taken && !stay ? taken.value : value
  const pairs = answers.length === 4 && width >= 320 && fontScale <= 1.3 && answers.every((a) => !a.detail && !a.picture && a.label.length <= SHORT)
  const pick = (next: T) => {
    haptic.select()
    setTaken({ value: next })
    if (stay) onPick(next)
    react(stay ? () => {} : () => onPick(next))
  }
  return (
    <ChoiceGroup label={label}>
      <View className="flex-row flex-wrap justify-between" style={{ rowGap: 12 }}>
        {answers.map((a) => (
          <View key={a.label} style={{ width: pairs ? '48.5%' : '100%' }}>
            <Option label={a.label} detail={a.detail} picture={a.picture} selected={chosen === a.value} onPress={() => pick(a.value)} />
          </View>
        ))}
      </View>
    </ChoiceGroup>
  )
}
