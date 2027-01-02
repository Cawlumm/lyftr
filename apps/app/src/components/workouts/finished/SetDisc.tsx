import { Image, Pressable, View, useWindowDimensions } from 'react-native'
import {
  formatDistance, formatDuration, formatNumber, formatRpe, setInputs, displayWeight, useTranslation,
  type EditSet, type TrackingType,
} from '@lyftr/shared'
import { AppText, interactive } from '../../ui'
import { OBJECT_IMAGES } from '../../ui/objects/images'

const NUM = require('../../../../assets/lift/num-bright.webp') as number
const NUM_BEST = require('../../../../assets/lift/num-cream.webp') as number
// The disc's ink, the same in both themes: the plate is.
const INK = '#0F172A'
const DISC = 76
// Under this a plate's words are drawn smaller with it.
const FULL_SIZE_TEXT = 72

/** A plate with a number over its hub and one under it: a set, wherever sets are drawn as plates. */
export function DiscFace({ best, size, top, bottom }: { best: boolean; size: number; top: string; bottom: string }) {
  const k = Math.min(1, size / FULL_SIZE_TEXT)
  // Five characters and more (182.5) are set smaller, inside the rim.
  const fit = Math.min(1, 4 / top.length)
  const word = { color: INK, fontVariant: ['tabular-nums' as const] }
  return (
    <View style={{ width: size, height: size }}>
      <Image source={best ? NUM_BEST : NUM} style={{ position: 'absolute', width: size, height: size }} />
      {/* More room below than above: the lower line stood against the rim. */}
      <View className="flex-1 items-center justify-between" style={{ paddingTop: size * 0.1, paddingBottom: size * 0.14 }}>
        <AppText maxFontSizeMultiplier={1.3} numberOfLines={1} className="font-sans-bold" style={[word, { fontSize: 16 * k * fit, lineHeight: 19 * k }]}>{top}</AppText>
        <AppText maxFontSizeMultiplier={1.3} numberOfLines={1} className="font-sans-bold" style={[word, { fontSize: 13 * k, lineHeight: 16 * k }]}>{bottom}</AppText>
      </View>
    </View>
  )
}

// What a plate says is by what the set holds; the type speaks only for one that holds nothing yet.
function held(set: EditSet, type: TrackingType) {
  const has = { weight: set.weight > 0, reps: set.reps >= 1, duration: (set.duration ?? 0) > 0, distance: (set.distance ?? 0) > 0 }
  return has.weight || has.reps || has.duration || has.distance ? has : setInputs(type)
}

/** A set in words, for a screen reader and for where a plate would say nothing. */
export function useSetWords(unit: string) {
  const { t } = useTranslation()
  return (set: EditSet, type: TrackingType) => {
    const has = held(set, type)
    const weight = has.weight && set.weight > 0 ? (unit ? `${formatNumber(displayWeight(set.weight, unit))} ${unit}` : '—') : ''
    const reps = has.reps ? t('common.count.reps', { count: set.reps }) : ''
    const distance = has.distance && set.distance ? formatDistance(set.distance, unit) : ''
    const time = has.duration && set.duration ? formatDuration(set.duration) : ''
    return [weight, reps, distance, time].filter(Boolean).join(', ') || '—'
  }
}

// One set as the plate it was: the number above the hub, the reps or the time below it. A run is a
// distance, which no plate shows.
export function SetDisc({ set, type, unit, number, best, onFoot, onPress }: {
  set: EditSet
  type: TrackingType
  unit: string
  /** Its place among the working sets, or among the warm-ups. */
  number: number
  best: boolean
  /** A distance covered on foot: it gets the shoe. A bike's gets no picture. */
  onFoot?: boolean
  onPress: () => void
}) {
  const { t } = useTranslation()
  const words = useSetWords(unit)
  const { fontScale, width } = useWindowDimensions()
  // The plate grows with large text, as far as three still stand side by side.
  // Four stand side by side on the narrowest phone too.
  const size = Math.round((width < 380 ? DISC - 4 : DISC) * Math.min(1.3, Math.max(1, fontScale)))
  const has = held(set, type)
  const weight = has.weight && set.weight > 0 ? (unit ? formatNumber(displayWeight(set.weight, unit)) : '—') : ''
  const time = has.duration && set.duration ? formatDuration(set.duration) : ''
  const top = weight || (has.reps ? formatNumber(set.reps, { decimals: 0 }) : time || '—')
  const bottom = weight ? (has.reps ? `× ${formatNumber(set.reps, { decimals: 0 })}` : time) : has.reps ? t('workouts.page.reps') : ''
  const warmup = !!set.is_warmup
  const rpe = set.rpe ? t('workouts.set.rpeValue', { value: formatRpe(set.rpe) }) : ''
  const label = [
    t(warmup ? 'workouts.set.warmupNumbered' : 'workouts.set.numbered', { number }),
    words(set, type), rpe, best ? t('workouts.page.best') : '',
  ].filter(Boolean).join(', ')
  const run = has.distance

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={best ? 'set-disc-best' : 'set-disc'}
      onPress={onPress}
      style={run ? undefined : { width: size, minHeight: size }}
      className={`items-center active:opacity-70 ${run ? 'min-h-11 w-full flex-row gap-2' : ''} ${interactive('hover:opacity-85')}`}
    >
      {run ? (
        <>
          {onFoot ? <Image source={OBJECT_IMAGES.shoe} style={{ width: 40, height: 40 }} resizeMode="contain" /> : null}
          <AppText variant="numeric" className="text-[21px] leading-[26px]">{set.distance ? formatDistance(set.distance, unit) : '—'}</AppText>
          <AppText variant="body" color="secondary">{time}</AppText>
        </>
      ) : (
        <View style={{ opacity: warmup ? 0.55 : 1 }}>
          <DiscFace best={best} size={size} top={top} bottom={bottom} />
        </View>
      )}
      {warmup ? <AppText variant="caption" color="secondary">{t('workouts.page.warmupShort')}</AppText> : null}
      {rpe ? <AppText variant="caption" color="secondary">{rpe}</AppText> : null}
    </Pressable>
  )
}
