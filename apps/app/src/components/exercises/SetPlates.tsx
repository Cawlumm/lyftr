import { useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { router, type Href } from 'expo-router'
import { displayWeight, formatNumber, useTranslation, type HistorySet } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, interactive, linkProps } from '../ui'
import { DiscFace } from '../workouts/finished/SetDisc'
import { setSpoken } from '../progress/words'

// One time an exercise was done: its day, and every set as a plate with its numbers on it. The best
// set ever is the cream one. The row is one link to the workout; a screen reader hears the sets.

const DISC = 66
const DAY_WIDTH = 86
const GAP = 6
const PER_ROW = 4

export function SetPlates({ day, record, sets, best, unit, href, label }: {
  day: string
  /** Words under the day, when this workout holds a record. */
  record?: string
  sets: HistorySet[]
  /** Which set is the best ever; -1 for none. */
  best: number
  unit: string
  href: string
  /** What the row is called, before its sets are said. */
  label: string
}) {
  const { t } = useTranslation()
  const { fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const large = fontScale > COMPACT_MAX_FONT_SCALE
  // Wide enough for the longest day said whole ("Wednesday", "miércoles"); at large text the day
  // takes a line of its own over the plates, so no word is ever broken.
  const dayWidth = large ? 0 : DAY_WIDTH
  const fits = width ? Math.floor((width - dayWidth - GAP * (PER_ROW - 1)) / PER_ROW) : DISC
  const size = large ? Math.round(DISC * Math.min(fontScale, 1.3)) : Math.min(DISC, Math.max(44, fits))
  const spoken = sets.map((s, i) => `${setSpoken(s, unit, t)}${i === best ? `, ${t('exercises.history.best')}` : ''}`).join('; ')
  return (
    <Pressable
      {...linkProps(href, () => router.push(href as unknown as Href))}
      accessibilityLabel={`${label}. ${spoken}. ${t('exercises.history.openWorkout')}`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className={`${large ? 'gap-1' : 'flex-row items-center'} py-1 active:opacity-70 ${interactive('hover:opacity-90', { inset: true })}`}
    >
      <View style={large ? undefined : { width: dayWidth }} className="pr-1">
        <AppText variant="bodySemibold" className="text-[14px] leading-[18px]">{day}</AppText>
        {record ? <AppText variant="caption" color="secondary" className="text-[11px] leading-[14px]">{record}</AppText> : null}
      </View>
      <View aria-hidden className={`${large ? '' : 'min-w-0 flex-1 justify-end'} flex-row flex-wrap`} style={{ gap: GAP }}>
        {sets.map((s, i) => {
          const loaded = s.weight > 0
          const top = loaded ? formatNumber(displayWeight(s.weight, unit)) : formatNumber(s.reps, { decimals: 0 })
          const under = loaded ? `× ${formatNumber(s.reps, { decimals: 0 })}` : t('exercises.history.repsWord', { count: s.reps })
          return (
            <View key={i} testID={i === best ? 'set-plate-best' : 'set-plate'}>
              <DiscFace best={i === best} size={size} top={top} bottom={under} />
            </View>
          )
        })}
      </View>
    </Pressable>
  )
}
