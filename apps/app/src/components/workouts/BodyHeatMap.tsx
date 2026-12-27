import { memo, useMemo, useState } from 'react'
import { Platform, View } from 'react-native'
import Body, { type Slug } from 'react-native-body-highlighter'
import { palette, useTranslation, type YearReviewMuscle } from '@lyftr/shared'
import { muscleChipLabel, muscleToBodySlugs } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { AppText } from '../ui'
import { bodyFigure, withRest } from './bodyFigure'

// Read-only front + back body shaded by how many sets each region took in a year. Sets are summed
// per body slug first (a muscle can span regions and regions can serve several muscles), then
// bucketed into STEPS intensities against the busiest region, so the ramp always uses its range.
// More is brighter on dark and darker on light: both run away from the empty fill.
const STEPS = 4
const RAMP = {
  light: [palette.brand[300], palette.brand[500], palette.brand[700], palette.brand[900]],
  dark: [palette.brand[800], palette.brand[600], palette.brand[400], palette.brand[200]],
} as const
const LABEL_MUSCLES = 3

const FIGURE_WIDTH = 200
const FIGURE_GAP = 16
const MAX_SCALE = 0.85

export const bucketSets = (muscles: YearReviewMuscle[]): { slug: Slug; intensity: number }[] => {
  const bySlug = new Map<string, number>()
  for (const { muscle, sets } of muscles ?? []) {
    if (!(sets > 0)) continue
    for (const slug of muscleToBodySlugs(muscle)) bySlug.set(slug, (bySlug.get(slug) ?? 0) + sets)
  }
  const max = Math.max(0, ...bySlug.values())
  if (max === 0) return []
  return [...bySlug].map(([slug, sets]) => ({
    slug: slug as Slug,
    intensity: Math.min(STEPS, Math.max(1, Math.ceil((sets / max) * STEPS))),
  }))
}

export const BodyHeatMap = memo(function BodyHeatMap({ muscles }: { muscles: YearReviewMuscle[] }) {
  const { isDark } = useTheme()
  const { t } = useTranslation()
  const [width, setWidth] = useState(0)
  const data = useMemo(() => bucketSets(muscles), [muscles])

  const scale = width > 0 ? Math.min(MAX_SCALE, (width - FIGURE_GAP) / 2 / FIGURE_WIDTH) : MAX_SCALE
  const top = [...(muscles ?? [])].filter((m) => m.sets > 0).sort((a, b) => b.sets - a.sets).slice(0, LABEL_MUSCLES)
  const summary = `${t('yearReview.top.muscles')}: ${top.map((m) => muscleChipLabel(m.muscle)).join(', ')}`
  const hidden = Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }
  const colors = [...RAMP[isDark ? 'dark' : 'light']]
  const fill = bodyFigure(isDark).rest

  return (
    <View accessible accessibilityRole={top.length > 0 ? 'image' : undefined} accessibilityLabel={top.length > 0 ? summary : undefined} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View {...hidden} className="flex-row items-start justify-center" style={{ gap: FIGURE_GAP }}>
        <View className="items-center gap-1">
          <Body data={withRest(data, fill)} side="front" scale={scale} colors={colors} defaultFill={fill} border="none" />
          <AppText variant="caption" color="muted">{t('bodyMap.front')}</AppText>
        </View>
        <View className="items-center gap-1">
          <Body data={withRest(data, fill)} side="back" scale={scale} colors={colors} defaultFill={fill} border="none" />
          <AppText variant="caption" color="muted">{t('bodyMap.back')}</AppText>
        </View>
      </View>
    </View>
  )
})
