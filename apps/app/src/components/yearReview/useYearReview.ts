import { useCallback, useEffect, useState } from 'react'
import { apiErrorMessage, useTranslation, type YearReview } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

// One year's rollup. `retry` re-asks without clearing what is already on screen's skeleton
// state, and a stale answer for a year the screen has since left is dropped.
export function useYearReview(year: number) {
  const { t } = useTranslation()
  const [review, setReview] = useState<YearReview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  // A different year is a different answer: never draw last year's figures under this year's header.
  useEffect(() => { setReview(null) }, [year])

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    client.statsAPI
      .year(year)
      .then((r) => { if (live) setReview(r) })
      .catch((err) => { if (live) setError(apiErrorMessage(err, t('yearReview.loadFailed'))) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [year, attempt, t])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { review, error, loading, retry }
}
