import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Sky } from './Sky'

/** Most pages are there sooner than this, and a sign that only blinks is worse than none. */
const QUIET_MS = 400

// A page on its way whose shape is not known yet: its own ground, and a small sign once it takes a while.
// A page with a known shape shows a Skeleton. `sky` is for a page that has Screen's or FormPage's sky.
export function Loading({ sky = false }: { sky?: boolean }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const [late, setLate] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setLate(true), QUIET_MS)
    return () => clearTimeout(id)
  }, [])
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')} className="flex-1 items-center justify-center bg-surface-base">
      {sky ? <Sky page /> : null}
      {late ? <ActivityIndicator aria-hidden color={accent} /> : null}
    </View>
  )
}
