import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { recapYearFor, todayStr, useTranslation, yearReview, yearReviewDismissedKey } from '@lyftr/shared'
import { AppText, IconButton } from '../ui'
import { ArrowRight, Star, X } from '../ui/icons'
import { Icon } from '../ui/Icon'
import { linkProps } from '../ui/link'
import { useServerInfo } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { useTheme } from '../../theme/useTheme'

// The dashboard's door to the recap in December and January. The card is dark in both themes, as
// in the design. The flag is per year; any storage failure reads as "not dismissed", so a broken
// store can only ever show the banner again, never hide the recap for good.
const GO = () => router.push('/year-review')

export function YearReviewBanner() {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const info = useServerInfo()
  const { year, showBanner } = recapYearFor(todayStr())
  const [dismissed, setDismissed] = useState<boolean | null>(null)

  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => storage.get(yearReviewDismissedKey(year)))
      .then((v) => live && setDismissed(v != null))
      .catch(() => live && setDismissed(false))
    return () => { live = false }
  }, [year])

  const dismiss = useCallback(() => {
    setDismissed(true)
    Promise.resolve().then(() => storage.set(yearReviewDismissedKey(year), '1')).catch(() => {})
  }, [year])

  if (!yearReview(info) || !showBanner || dismissed !== false) return null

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
          <AppText variant="bodySemibold" style={{ color: '#ffffff' }}>{t('yearReview.bannerTitle', { year })}</AppText>
          <View className="flex-row items-center gap-1">
            <AppText variant="caption" style={{ color: brand.cyanLight }}>{t('yearReview.bannerBody')}</AppText>
            <ArrowRight size={12} color={brand.cyanLight} />
          </View>
        </View>
      </Pressable>
      <IconButton icon={X} label={t('yearReview.dismiss')} onPress={dismiss} size="lg" />
    </View>
  )
}
