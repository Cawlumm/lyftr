import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type ScrollViewInstance, type NativeSyntheticEvent } from 'react-native'
import { router } from 'expo-router'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { recapName, useTranslation } from '@lyftr/shared'
import { AppText, ErrorState, Icon, Screen, SR_ONLY, Skeleton, Toast, interactive, touchTarget } from '../ui'
import { WEB_BUTTON } from '../ui/interaction'
import { AlertCircle, ChevronLeft, ChevronRight, Dumbbell, Share, X } from '../ui/icons'
import { useSessionPillInset } from '../workouts/SessionPill'
import { useSettingsStore } from '../../lib/lyftr'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useMotion } from '../../lib/useMotion'
import { DURATION, EASING } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'
import { CardView } from './cards'
import { LittleDataCard } from './LittleDataCard'
import { ShareCardSheet } from './ShareCardSheet'
import { CARD_KINDS } from './types'
import { useYearReview } from './useYearReview'

const close = () => (router.canGoBack() ? router.back() : router.replace('/'))

function Header({ year }: { year: number }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const hit = touchTarget(44, 44)
  return (
    <View className="flex-row items-center justify-between">
      <View className="flex-row items-center gap-2">
        <View className="h-7 w-7 items-center justify-center rounded-lg bg-brand-500">
          <Icon icon={Dumbbell} size={16} color="#ffffff" strokeWidth={2.5} />
        </View>
        <AppText variant="heading" headingLevel={1}>{t('yearReview.title')}</AppText>
        <AppText variant="numeric" color="muted" className="text-lg">{String(year)}</AppText>
      </View>
      <Pressable
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel={t('yearReview.close')}
        role={WEB_BUTTON}
        className={hit.outer}
        style={hit.style}
      >
        <View className={`h-11 w-11 items-center justify-center rounded-xl group-active/hit:bg-surface-muted group-hover/hit:bg-surface-muted ${hit.inner}`}>
          <Icon icon={X} size={20} color={colors.txPrimary} />
        </View>
      </Pressable>
    </View>
  )
}

// The segment for the card on screen fills left to right as it arrives.
function Segment({ pos }: { pos: number }) {
  // pos: -1 already seen, 0 on screen, 1 still ahead
  const state = pos
  const { reduced } = useMotion()
  const fill = useSharedValue(state < 0 ? 1 : 0)
  useEffect(() => {
    if (state > 0) { fill.value = 0; return }
    if (state < 0 || reduced) { fill.value = 1; return }
    fill.value = 0
    fill.value = withTiming(1, { duration: DURATION.slow, easing: EASING.enter })
  }, [state, reduced, fill])
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))
  return (
    <View className="h-1 flex-1 overflow-hidden rounded-sm bg-surface-border">
      <Animated.View className="h-1 rounded-sm bg-brand-500" style={style} />
    </View>
  )
}

function Segments({ index }: { index: number }) {
  return (
    <View className="flex-row gap-1" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {CARD_KINDS.map((k, i) => <Segment key={k} pos={Math.sign(i - index)} />)}
    </View>
  )
}

function NavButton({ icon, label, onPress, disabled }: { icon: typeof ChevronLeft; label: string; onPress: () => void; disabled: boolean }) {
  const { colors } = useTheme()
  return (
    // Stays focusable at the ends (aria-disabled, not disabled): disabling the focused button
    // on the last card dropped keyboard focus to the page.
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      role={WEB_BUTTON}
      className={`h-[52px] w-14 items-center justify-center rounded-2xl border border-surface-border bg-surface-raised active:bg-surface-muted ${disabled ? 'opacity-40' : ''} ${interactive('hover:bg-surface-muted', { disabled })}`}
    >
      <Icon icon={icon} size={22} color={colors.txPrimary} />
    </Pressable>
  )
}

function Skeletons() {
  const { t } = useTranslation()
  return (
    <View accessibilityLabel={t('common.loading')} aria-busy className="flex-1 gap-4">
      <Skeleton height={12} width={90} />
      <Skeleton height={56} width="70%" radius={12} />
      <View className="flex-row gap-2.5">
        <Skeleton height={64} className="flex-1" radius={16} />
        <Skeleton height={64} className="flex-1" radius={16} />
      </View>
      <Skeleton height={140} radius={16} />
    </View>
  )
}

export function YearReviewScreen({ year }: { year: number }) {
  const { t } = useTranslation()
  const { review, error, loading, retry } = useYearReview(year)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  // Every figure is in the reader's unit, and the store starts on a lbs default: wait for the
  // real settings rather than show a kg user their year in lbs.
  const settingsLoaded = useSettingsStore((s) => s.loaded)
  const settingsFailed = useSettingsStore((s) => s.loadFailed)
  const displayName = useSettingsStore((s) => s.settings.display_name)
  const insets = useSafeAreaInsets()
  const pill = useSessionPillInset()
  const { lg } = useBreakpoint()
  const { reduced } = useMotion()
  const pager = useRef<ScrollViewInstance>(null)
  const settling = useRef<number | null>(null)
  const [pageW, setPageW] = useState(0)
  const [pageH, setPageH] = useState(0)
  const [index, setIndex] = useState(0)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)

  useEffect(() => { fetchSettings() }, [fetchSettings])
  useEffect(() => { setIndex(0) }, [year])
  // A resize (rotation, a desktop window) changes the page width: keep the current card in view.
  useEffect(() => {
    if (pageW > 0) pager.current?.scrollTo({ x: index * pageW, animated: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageW])

  // A page is exactly the pager's own measured width. Guessing from the window drew 1240px
  // pages inside a 534px card on desktop, so each card was cut off and its neighbour leaked in.
  const width = pageW
  const total = CARD_KINDS.length
  const name = recapName(displayName)
  const weightUnit = unit === 'kg' ? 'kg' : 'lbs'

  const goTo = useCallback((i: number) => {
    const next = Math.max(0, Math.min(total - 1, i))
    settling.current = next
    setIndex(next)
    pager.current?.scrollTo({ x: next * width, animated: !reduced })
  }, [reduced, total, width])

  // A swipe (or a trackpad scroll on web) settles on a page boundary; a button press already
  // set the page, so scroll events on the way there are ignored until it arrives.
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return
    const x = e.nativeEvent.contentOffset.x
    const page = Math.round(x / width)
    if (settling.current !== null) {
      if (page === settling.current && Math.abs(x - page * width) < 2) settling.current = null
      return
    }
    if (Math.abs(x - page * width) < 2) setIndex(Math.max(0, Math.min(total - 1, page)))
  }

  const bottomGap = pill > 0 ? 72 : 0
  const pad = { paddingBottom: Math.max(insets.bottom, 12) + 4 + (lg && Platform.OS === 'web' ? bottomGap : 0) }

  if ((loading && !review) || (!settingsLoaded && !error)) {
    return (
      <Screen maxWidth="narrow" className="gap-2.5 pt-3">
        <Header year={year} />
        <View className="flex-1 rounded-3xl border border-surface-border bg-surface-raised p-5"><Skeletons /></View>
        <View style={pad} />
      </Screen>
    )
  }

  if (error || !review || settingsFailed) {
    const again = () => { if (settingsFailed) fetchSettings(); if (error || !review) retry() }
    return (
      <Screen maxWidth="narrow" className="gap-2.5 pt-3">
        <Header year={year} />
        <ErrorState size="page" title={t('yearReview.title')} message={error ?? t('yearReview.loadFailed')} onRetry={again} retrying={loading} />
      </Screen>
    )
  }

  if (!review.eligible) {
    return (
      <Screen maxWidth="narrow" className="gap-2.5 pt-3">
        <Header year={review.year} />
        <View className="flex-1 rounded-3xl border border-surface-border bg-surface-raised p-5">
          <LittleDataCard review={review} />
        </View>
        <View style={pad} />
      </Screen>
    )
  }

  return (
    <Screen maxWidth="narrow" className="gap-2.5 pt-3">
      <Segments index={index} />
      <Header year={review.year} />
      <View
        className="flex-1 overflow-hidden rounded-3xl border border-surface-border bg-surface-raised"
        style={bottomGap && !(lg && Platform.OS === 'web') ? { marginBottom: bottomGap } : undefined}
      >
        <ScrollView
          ref={pager}
          testID="year-review-pager"
          onLayout={(e) => { setPageW(Math.round(e.nativeEvent.layout.width)); setPageH(Math.round(e.nativeEvent.layout.height)) }}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={() => { settling.current = null }}
        >
          {width > 0 && CARD_KINDS.map((kind, i) => {
            const active = i === index
            return (
              <View
                key={kind}
                style={{ width, height: pageH || undefined }}
                aria-hidden={!active}
                accessibilityElementsHidden={!active}
                importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
              >
                {/* Only the shown card's scroller takes focus: browsers make any overflowing box tabbable, and
                    Tab into a hidden card scrolled the pager three cards ahead. */}
                <ScrollView focusable={active} contentContainerStyle={{ flexGrow: 1, padding: 20 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
                  <CardView kind={kind} active={active} review={review} name={name} weightUnit={weightUnit} />
                </ScrollView>
              </View>
            )
          })}
        </ScrollView>
      </View>
      <View accessibilityLiveRegion="polite" aria-live="polite" style={SR_ONLY}>
        <AppText>{t('yearReview.progress', { n: index + 1, total })}</AppText>
      </View>
      <View className="flex-row gap-2" style={pad}>
        <NavButton icon={ChevronLeft} label={t('yearReview.prev')} onPress={() => goTo(index - 1)} disabled={index === 0} />
        <Pressable
          onPress={() => setSharing(true)}
          accessibilityRole="button"
          role={WEB_BUTTON}
          className={`h-[52px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-700 active:bg-brand-800 ${interactive('hover:bg-brand-800')}`}
        >
          <Icon icon={Share} size={20} color="#ffffff" />
          <AppText variant="bodySemibold" color="white" className="text-base">{t('yearReview.share')}</AppText>
        </Pressable>
        <NavButton icon={ChevronRight} label={t('yearReview.next')} onPress={() => goTo(index + 1)} disabled={index === total - 1} />
      </View>
      <ShareCardSheet open={sharing} onClose={() => setSharing(false)} kind={CARD_KINDS[index]} review={review} name={name} weightUnit={weightUnit} onShareFailed={setShareError} />
      {shareError ? <Toast variant="error" icon={AlertCircle} title={shareError} onDismiss={() => setShareError(null)} /> : null}
    </Screen>
  )
}
