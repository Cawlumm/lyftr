import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { FIRST_WORKOUTS, recapYearFor, todayStr, useTranslation, yearReview, yearReviewDismissedKey } from '@lyftr/shared'
import { AppText, IconButton } from '../ui'
import { ArrowRight, Star, X } from '../ui/icons'
import { Icon } from '../ui/Icon'
import { linkProps } from '../ui/link'
import { client, useServerInfo } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { useTheme } from '../../theme/useTheme'

// The dashboard's door to the recap in December and January. The card is dark in both themes, as
// in the design. The flag is per year; any storage failure reads as "not dismissed", so a broken
// store can only ever show the banner again, never hide the recap for good.
const GO = () => router.push('/year-review')

// How long the host page may hold its skeleton for the server's answer, in season only. Past
// this the page shows without the banner rather than keep a person waiting on a slow /info.
export const BANNER_WAIT_MS = 600

export interface YearReviewBannerState {
  // The host keeps its loading skeleton while this is true, so the banner appears in the same
  // frame as the content. Inserting it afterwards pushed the loaded dashboard down - a layout
  // shift the CLS budget in e2e dashboard.spec rejects.
  pending: boolean
  show: boolean
  year: number
  dismiss: () => void
}

export function useYearReviewBanner(): YearReviewBannerState {
  const info = useServerInfo()
  const { year, showBanner } = recapYearFor(todayStr())
  const [dismissed, setDismissed] = useState<boolean | null>(showBanner ? null : true)
  const [waited, setWaited] = useState(!showBanner)
  // The year's own workout count: a recap of nothing, or of someone's first workout, is not "ready". A failed read hides the
  // banner, since the recap behind it would fail the same way.
  const [workouts, setWorkouts] = useState<number | null>(showBanner ? null : 0)

  useEffect(() => {
    if (!showBanner) return
    let live = true
    Promise.resolve()
      .then(() => storage.get(yearReviewDismissedKey(year)))
      .then((v) => live && setDismissed(v != null))
      .catch(() => live && setDismissed(false))
    const timer = setTimeout(() => live && setWaited(true), BANNER_WAIT_MS)
    return () => { live = false; clearTimeout(timer) }
  }, [year, showBanner])

  // canShow: the server offers it and it was not dismissed. The count is asked for as soon as
  // that is not ruled out, so an /info still in flight does not delay it (on a slow link the
  // two used to go out seconds apart); a server that says no is never asked.
  const canShow = yearReview(info) && dismissed === false
  const mayShow = (info === null || yearReview(info)) && dismissed === false
  useEffect(() => {
    if (!mayShow) return
    let live = true
    client.statsAPI.year(year).then((r) => live && setWorkouts(r.workouts ?? 0), () => live && setWorkouts(0))
    return () => { live = false }
  }, [mayShow, year])

  const dismiss = useCallback(() => {
    setDismissed(true)
    Promise.resolve().then(() => storage.set(yearReviewDismissedKey(year), '1')).catch(() => {})
  }, [year])

  // Decided once the dismissal is read and the flag is known (or the wait is over). A server
  // answer that missed the wait stays away for this visit; the info is cached for the next one.
  // A count that misses the wait does not: the wait only caps the skeleton, and the banner
  // appears when a count that is enough arrives.
  // Fixed in the very render it becomes known, so it can never flip to "show" a frame after the
  // content appeared.
  const decided = useRef<boolean | null>(showBanner ? null : false)
  if (decided.current === null && dismissed !== null && ((info !== null && (!canShow || workouts !== null)) || waited)) {
    decided.current = canShow
  }

  return { pending: decided.current === null, show: !!decided.current && dismissed === false && (workouts ?? 0) >= FIRST_WORKOUTS, year, dismiss }
}

export function YearReviewBanner({ state }: { state: YearReviewBannerState }) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  if (!state.show) return null
  return (
    <View className="flex-row items-center rounded-2xl p-3.5" style={{ backgroundColor: '#0f172a', gap: 4 }}>
      <Pressable
        {...linkProps('/year-review', GO)}
        className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-3 active:opacity-80"
      >
        <View className="h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: 'rgba(0,184,217,0.18)' }}>
          <Icon icon={Star} size="lg" color={brand.cyanLight} />
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold" style={{ color: '#ffffff' }}>{t('yearReview.bannerTitle', { year: state.year })}</AppText>
          <View className="flex-row items-center gap-1">
            <AppText variant="caption" style={{ color: brand.cyanLight }}>{t('yearReview.bannerBody')}</AppText>
            <ArrowRight size={12} color={brand.cyanLight} />
          </View>
        </View>
      </Pressable>
      <IconButton icon={X} label={t('yearReview.dismiss')} onPress={state.dismiss} size="lg" />
    </View>
  )
}
