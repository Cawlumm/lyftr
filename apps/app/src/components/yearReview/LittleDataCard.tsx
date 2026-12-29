import { Image, View } from 'react-native'
import { router } from 'expo-router'
import { recapYearFor, todayStr, useTranslation, type YearReview } from '@lyftr/shared'
import { AppText, Button } from '../ui'
import { BRAND_IMAGES } from '../ui/brand'

// Under the server's minimum: no thin statistics, no share. The current year says how far is left;
// a finished year cannot be logged into any more, so it says what a recap needs.
export function LittleDataCard({ review }: { review: YearReview }) {
  const { t } = useTranslation()
  const open = review.year >= recapYearFor(todayStr()).year
  const left = Math.max(0, review.min_workouts - review.workouts)
  return (
    <View className="flex-1 items-center justify-center gap-4 px-2 pb-10">
      <Image source={BRAND_IMAGES.mascotParty} accessible={false} alt="" resizeMode="contain" style={{ width: 170, height: 170 }} />
      <AppText variant="heading" headingLevel={2} className="text-center">{t(review.workouts ? 'yearReview.little.title' : 'yearReview.little.none')}</AppText>
      {review.workouts ? (
        <AppText variant="body" color="secondary" className="text-center">
          {t('yearReview.little.logged', { count: review.workouts, year: String(review.year) })}{' '}
          {open
            ? t('yearReview.little.more', { count: left })
            : t('yearReview.little.closed', { min: review.min_workouts })}
        </AppText>
      ) : null}
      {open ? <Button size="pill" title={t('yearReview.little.start')} onPress={() => router.replace('/workouts/start')} className="self-stretch" /> : null}
    </View>
  )
}
