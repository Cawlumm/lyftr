import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { recapYearFor, todayStr, useTranslation, yearReview, yearReviewDismissedKey } from '@lyftr/shared'
import { AppText, IconButton, interactive } from '../ui'
import { PRESS } from '../ui/interaction'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { X } from '../ui/icons'
import { linkProps } from '../ui/link'
import { popupShown } from '../../lib/asked'
import { client, useServerInfo } from '../../lib/lyftr'
import { storage } from '../../lib/storage'

// The dashboard's door to the recap in December and January. A note line at the top of
// Home. The flag is per year; any storage failure reads as "not dismissed", so a broken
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
  // The recap's own word on whether the year has enough workouts: the page behind the banner asks the same. A failed read
  // hides the banner, since the recap would fail the same way.
  const [enough, setEnough] = useState<boolean | null>(showBanner ? null : false)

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
  const canShow = yearReview(info) && dismissed === false && !popupShown()
  const mayShow = (info === null || yearReview(info)) && dismissed === false
  useEffect(() => {
    if (!mayShow) return
    let live = true
    client.statsAPI.year(year).then((r) => live && setEnough(!!r.eligible), () => live && setEnough(false))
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
  if (decided.current === null && dismissed !== null && ((info !== null && (!canShow || enough !== null)) || waited)) {
    decided.current = canShow
  }

  return { pending: decided.current === null, show: !!decided.current && dismissed === false && !!enough, year, dismiss }
}

export function YearReviewBanner({ state }: { state: YearReviewBannerState }) {
  const { t } = useTranslation()
  if (!state.show) return null
  return (
    <View className="mb-3 min-h-[60px] flex-row items-center gap-1 rounded-[20px] border border-surface-border bg-surface-raised py-1.5 pl-2.5 pr-1.5">
      <Pressable
        {...linkProps('/year-review', GO)}
        className={`min-h-[48px] min-w-0 flex-1 flex-row items-center gap-3 rounded-xl ${PRESS.row} ${interactive('hover:opacity-80', { inset: true })}`}
      >
        <Image source={OBJECT_IMAGES.plates} accessible={false} aria-hidden style={{ width: 48, height: 48 }} resizeMode="contain" />
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{t('yearReview.bannerTitle', { year: state.year })}</AppText>
          <AppText variant="caption">{t('yearReview.bannerBody')}</AppText>
        </View>
      </Pressable>
      <IconButton icon={X} label={t('yearReview.dismiss')} onPress={state.dismiss} variant="ghost" size="md" />
    </View>
  )
}
