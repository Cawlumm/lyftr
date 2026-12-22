import { useState } from 'react'
import { Image, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { router, type Href } from 'expo-router'
import { displayWeight, formatNumber, useTranslation, type HistorySet } from '@lyftr/shared'
import { AppText, interactive, linkProps } from '../ui'
import { PLATE } from '../ui/objects/hues'
import { ART } from '../progress/liftArt'
import { setSpoken } from '../progress/words'

// One time an exercise was done: its day, and every set as a plate with its numbers on it. The best
// set ever is the cream one. The row is one link to the workout; a screen reader hears the sets.

const DISC = 66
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
  const scale = Math.min(Math.max(fontScale, 1), 1.5)
  const dayWidth = Math.round(82 * scale)
  // Four to a row where they fit; at large text the plate grows and fewer do.
  const fits = width ? Math.floor((width - dayWidth - GAP * (PER_ROW - 1)) / PER_ROW) : DISC
  const size = scale > 1 ? Math.round(DISC * Math.min(scale, 1.3)) : Math.min(DISC, Math.max(44, fits))
  const spoken = sets.map((s, i) => `${setSpoken(s, unit, t)}${i === best ? `, ${t('exercises.history.best')}` : ''}`).join('; ')
  return (
    <Pressable
      {...linkProps(href, () => router.push(href as unknown as Href))}
      accessibilityLabel={`${label}. ${spoken}. ${t('exercises.history.openWorkout')}`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className={`flex-row items-center py-1 active:opacity-70 ${interactive('hover:opacity-90', { inset: true })}`}
    >
      <View style={{ width: dayWidth }} className="pr-1">
        <AppText variant="bodySemibold" className="text-[14px] leading-[18px]">{day}</AppText>
        {record ? <AppText variant="caption" color="secondary" className="text-[11px] leading-[14px]">{record}</AppText> : null}
      </View>
      <View aria-hidden className="min-w-0 flex-1 flex-row flex-wrap justify-end" style={{ gap: GAP }}>
        {sets.map((s, i) => {
          const loaded = s.weight > 0
          const top = loaded ? formatNumber(displayWeight(s.weight, unit)) : formatNumber(s.reps, { decimals: 0 })
          const under = loaded ? `× ${formatNumber(s.reps, { decimals: 0 })}` : t('exercises.history.repsWord', { count: s.reps })
          return (
            <View key={i} testID={i === best ? 'set-plate-best' : 'set-plate'} style={{ width: size, height: size }}>
              <Image source={i === best ? ART.discBest : ART.disc} resizeMode="stretch" style={{ position: 'absolute', width: size, height: size }} />
              <View className="h-full items-center justify-between" style={{ paddingVertical: size * 0.09 }}>
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit className="font-display" style={{ color: PLATE.onFelt, fontSize: size * 0.24, lineHeight: size * 0.27 }}>{top}</Text>
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} className="font-sans-bold" style={{ color: PLATE.onFelt, fontSize: size * 0.18, lineHeight: size * 0.21 }}>{under}</Text>
              </View>
            </View>
          )
        })}
      </View>
    </Pressable>
  )
}
