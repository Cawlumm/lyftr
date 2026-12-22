import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type ScrollViewInstance, type NativeSyntheticEvent } from 'react-native'
import { router } from 'expo-router'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { recapName, useTranslation } from '@lyftr/shared'
import { AppText, Button, ErrorState, Icon, IconButton, Screen, SR_ONLY, Skeleton, Toast, interactive } from '../ui'
import { WEB_BUTTON } from '../ui/interaction'
import { AlertCircle, ChevronLeft, ChevronRight, Share, X } from '../ui/icons'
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

// The close button, beside the segments that say which page this is.
function Close() {
  const { t } = useTranslation()
  return <IconButton icon={X} label={t('yearReview.close')} onPress={close} variant="ghost" size="md" />
}

// A page with nothing to page through: the way out, and what there is to say.
function Plain({ year, children }: { year: number; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Screen maxWidth="narrow" className="pt-2" tallSky>
      <AppText style={SR_ONLY} variant="heading" headingLevel={1}>{`${t('yearReview.title')} ${year}`}</AppText>
      <View className="flex-row justify-end"><Close /></View>
      {children}
    </Screen>
  )
}

// The segment for the card on screen fills left to right as it arrives.
function Segment({ pos }: { pos: number }) {
  // pos: -1 already seen, 0 on screen, 1 still ahead
  const state = pos
  const { reduced } = useMotion()
  const { colors } = useTheme()
  const fill = useSharedValue(state < 0 ? 1 : 0)
  useEffect(() => {
    if (state > 0) { fill.value = 0; return }
    if (state < 0 || reduced) { fill.value = 1; return }
    fill.value = 0
    fill.value = withTiming(1, { duration: DURATION.slow, easing: EASING.enter })
  }, [state, reduced, fill])
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))
  // Inline colour and height: a Reanimated View takes no className on web.
  return (
    <View className="h-1 flex-1 overflow-hidden rounded-sm bg-tx-primary/15">
      <Animated.View style={[{ height: 4, borderRadius: 2, backgroundColor: colors.txPrimary }, style]} />
    </View>
  )
}

function Segments({ index }: { index: number }) {
  return (
    <View className="flex-1 flex-row gap-1" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {CARD_KINDS.map((k, i) => <Segment key={k} pos={Math.sign(i - index)} />)}
    </View>
  )
}

function Arrow({ icon, label, onPress, disabled }: { icon: typeof ChevronLeft; label: string; onPress: () => void; disabled: boolean }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      role={WEB_BUTTON}
      className={`h-14 w-12 items-center justify-center rounded-full active:bg-surface-muted ${disabled ? 'opacity-30' : ''} ${interactive('hover:bg-surface-muted', { disabled })}`}
    >
      <Icon icon={icon} size={26} color={colors.txPrimary} />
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
  const { lg } = useBreakpoint()
  const { reduced } = useMotion()
  const pager = useRef<ScrollViewInstance>(null)
  // Where the pages begin on screen, to tell which half a tap fell on.
  const frame = useRef<ComponentRef<typeof View>>(null)
  const left = useRef(0)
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

  const pad = { paddingBottom: Math.max(insets.bottom, 12) + 4 }

  if ((loading && !review) || (!settingsLoaded && !error)) {
    return <Plain year={year}><Skeletons /></Plain>
  }

  if (error || !review || settingsFailed) {
    const again = () => { if (settingsFailed) fetchSettings(); if (error || !review) retry() }
    return (
      <Plain year={year}>
        <ErrorState size="page" title={t('yearReview.title')} message={error ?? t('yearReview.loadFailed')} onRetry={again} retrying={loading} />
      </Plain>
    )
  }

  if (!review.eligible) {
    return (
      <Plain year={review.year}>
        <LittleDataCard review={review} />
      </Plain>
    )
  }

  return (
    <Screen maxWidth="narrow" className="pt-2" tallSky>
      <AppText style={SR_ONLY} variant="heading" headingLevel={1}>{`${t('yearReview.title')} ${review.year}`}</AppText>
      <View className="flex-row items-center gap-2">
        <Segments index={index} />
        <Close />
      </View>
      <View
        ref={frame}
        className="flex-1"
        collapsable={false}
        onLayout={() => frame.current?.measureInWindow((x) => { left.current = x })}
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
                <ScrollView focusable={active} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 4, paddingBottom: 16 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
                  {/* A tap on the right half goes on, on the left half back, beside the arrows, which are
                      what a screen reader and a keyboard use. */}
                  <Pressable
                    testID={`year-page-${kind}`}
                    accessible={false}
                    focusable={false}
                    {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
                    onPress={(e) => goTo(e.nativeEvent.pageX - left.current < width / 2 ? i - 1 : i + 1)}
                    style={{ flexGrow: 1 }}
                  >
                    <CardView kind={kind} active={active} review={review} name={name} weightUnit={weightUnit} />
                  </Pressable>
                </ScrollView>
              </View>
            )
          })}
        </ScrollView>
      </View>
      <View accessibilityLiveRegion="polite" aria-live="polite" style={SR_ONLY}>
        <AppText>{t('yearReview.progress', { n: index + 1, total })}</AppText>
      </View>
      {/* The arrows stay focusable at the ends (aria-disabled, not disabled): disabling the focused
          button on the last page dropped keyboard focus to the page. */}
      <View className="flex-row items-center gap-2" style={pad}>
        <Arrow icon={ChevronLeft} label={t('yearReview.prev')} onPress={() => goTo(index - 1)} disabled={index === 0} />
        <Button size="pill" title={t('yearReview.share')} icon={Share} onPress={() => setSharing(true)} className="flex-1" />
        <Arrow icon={ChevronRight} label={t('yearReview.next')} onPress={() => goTo(index + 1)} disabled={index === total - 1} />
      </View>
      <ShareCardSheet open={sharing} onClose={() => setSharing(false)} review={review} name={name} weightUnit={weightUnit} onShareFailed={setShareError} />
      {shareError ? <Toast variant="error" icon={AlertCircle} title={shareError} onDismiss={() => setShareError(null)} /> : null}
    </Screen>
  )
}
