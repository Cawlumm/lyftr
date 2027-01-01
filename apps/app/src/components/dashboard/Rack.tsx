import { Image, Platform, Pressable, Text, View } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Path } from 'react-native-svg'
import { router } from 'expo-router'
import { formatDay, useTranslation } from '@lyftr/shared'
import { Icon, interactive, linkProps } from '../ui'
import { STEEL } from '../ui/objects/hues'
import { Pole } from '../ui/objects/steel'
import { CloudOff } from '../ui/icons'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'
import { RACK_MOTION } from '../../theme/lyftrMotion'
import { PLANK, RACK_COLOURS, RACK_PLATE } from './rackArt'
import type { RackDay } from './week'
import { useOnPhone } from '../../lib/onPhone'

const SHELF = 48
// An empty day's pole; how far a pole stands out of its top plate, and how deep it sits in the hole.
const BARE_POLE = 30
const TIP = 19
const STRETCH = 'none'
const POLE_SEAT = 1.4
/** A week with nothing on it yet: bare poles, without the room of the plates to come. */
const BARE = { height: 104, stack: 0 }
export const rackFor = (days: RackDay[], size: ReturnType<typeof rackSize>) => (days.some((d) => d.groups.length) ? size : BARE)
export const rackSize = ({ wide, short }: { wide: boolean; short: boolean }) =>
  wide ? { height: 280, stack: 214 } : short ? { height: 172, stack: 108 } : { height: 236, stack: 170 }

// The outline of the plates to come: a lid lying as they do, two sides, and an edge for each set.
function HollowPile({ sets, pitch, rim, today, from, height }: { sets: number; pitch: number; rim: number; today: boolean; from: number; height: number }) {
  const { isDark, colors } = useTheme()
  const W = RACK_PLATE.width
  const line = today ? 2 : 1.5
  const [l, r, top, foot] = [line / 2, W - line / 2, rim + line / 2, Math.max(rim * 2, height) - rim - line / 2]
  const rx = (r - l) / 2
  const front = (y: number) => `M${l} ${y} A${rx} ${rim} 0 0 0 ${r} ${y}`
  return (
    <View testID="rack-planned" pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', bottom: from, width: '100%', maxWidth: W, height, opacity: today ? 1 : 0.5 }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio={STRETCH}>
        <Path d={`M${l} ${top} A${rx} ${rim} 0 0 1 ${r} ${top} V${foot} A${rx} ${rim} 0 0 1 ${l} ${foot} Z`} fill={STEEL[isDark ? 'dark' : 'light'].spot} />
        {Array.from({ length: Math.max(0, sets - 1) }, (_, i) => foot - (i + 1) * pitch).filter((y) => y > top + pitch / 2).map((y) => (
          <Path key={y} d={front(y)} fill="none" stroke={colors.txSecondary} strokeWidth={1} opacity={0.35} />
        ))}
        <Path d={`${front(top)} M${l} ${top} A${rx} ${rim} 0 0 1 ${r} ${top} V${foot} A${rx} ${rim} 0 0 1 ${l} ${foot} V${top}`} fill="none" stroke={today ? colors.txPrimary : colors.txSecondary} strokeWidth={line} />
      </Svg>
    </View>
  )
}

function Day({ entry, today, pitch, drop }: { entry: RackDay; today: boolean; pitch: number; drop: boolean }) {
  const { t } = useTranslation()
  const onPhone = useOnPhone()
  const { colors } = useTheme()
  // The picture keeps its shape until a crowded peg has to squeeze the pile.
  const squash = Math.min(1, pitch / RACK_PLATE.pitch)
  const height = RACK_PLATE.height * squash
  const sized = entry.groups.flatMap((n, group) =>
    Array.from({ length: n }, (_, i) => ({
      colour: RACK_COLOURS[group % RACK_COLOURS.length],
      solid: entry.how === 'done' || i < (entry.filled?.[group] ?? 0),
    })))
  // Done sets lie at the bottom: a felt plate cannot float over one still to come.
  const plates = [...sized.filter((p) => p.solid), ...sized.filter((p) => !p.solid)]
  const solid = plates.filter((p) => p.solid).length
  const top = plates.length * pitch
  // Sets still to come are the empty outline of their pile: no plate is drawn for what is not done.
  const plateTop = (n: number) => (n ? (n - 1) * pitch + height - 3 : 0)
  const rim = height * 0.3
  // It stands on the lid of the last plate done.
  const hollow = solid < plates.length ? { from: solid ? plateTop(solid) - rim * 2 : 0, to: plateTop(plates.length) } : null
  // The pole stands behind what is on it, and comes up again out of the top plate's hole.
  const behind = solid ? solid * pitch + 18 : hollow ? hollow.to + 9 : BARE_POLE
  const hole = SHELF - 3 + solid * pitch - pitch + height - RACK_PLATE.hole * squash - POLE_SEAT
  const at = (i: number) => ({ position: 'absolute', alignSelf: 'center', bottom: SHELF - 3 + i * pitch, width: '100%', maxWidth: RACK_PLATE.width, height }) as const

  const sets = t('common.count.sets', { count: plates.length })
  const day = today ? t('common.day.today') : formatDay(entry.day, 'weekdayLong')
  const label = entry.how === 'done' ? t(!entry.queued ? 'home.rack.done' : onPhone ? 'home.rack.doneUnsaved' : 'home.rack.doneQueued', { day, sets })
    : entry.how === 'none' ? t('home.rack.none', { day }) : t('home.rack.planned', { day, sets })

  const body = (
    <>
      {behind ? <Pole style={{ alignSelf: 'center', bottom: SHELF, height: behind }} /> : null}
      {plates.slice(0, solid).map((p, i) => (
        <Animated.View key={drop ? `drop${i}` : i} entering={drop ? FadeInUp.delay(i * RACK_MOTION.stepMs).duration(RACK_MOTION.ms) : undefined} style={at(i)}>
          <Image source={RACK_PLATE.image[p.colour]} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
        </Animated.View>
      ))}
      {solid ? <Pole through style={{ alignSelf: 'center', bottom: hole, height: hollow ? SHELF + hollow.to + 9 - hole : TIP }} /> : null}
      {hollow ? <HollowPile sets={plates.length - solid} pitch={pitch} rim={rim} today={today} from={SHELF + hollow.from} height={hollow.to - hollow.from} /> : null}
      {entry.queued ? (
        <View style={{ position: 'absolute', alignSelf: 'center', bottom: SHELF + top + 22 }}>
          <Icon icon={CloudOff} size="md" color={colors.txSecondary} />
        </View>
      ) : null}
      <View className="absolute bottom-0 left-0 right-0 h-[32px] items-center justify-center">
        {/* The mark is a view of its own: Android leaves a colour square when it is put on a view already drawn. */}
        <View key={today ? 'today' : 'day'} className={`h-[28px] min-w-[28px] items-center justify-center rounded-full px-1 ${today ? 'bg-cta' : ''}`}>
          <Text maxFontSizeMultiplier={1.3} className={`text-[13.5px] uppercase ${today ? 'font-sans-bold text-cta-ink' : 'font-sans-semibold text-tx-secondary'}`}>
            {formatDay(entry.day, 'weekdayNarrow')}
          </Text>
        </View>
      </View>
    </>
  )

  // A trained day opens its workout; the others are a picture with a name.
  if (entry.workoutId !== undefined) {
    const href = `/workouts/${entry.workoutId}`
    return (
      <Pressable
        {...linkProps(href, () => { haptic.select(); router.navigate(href as never) })}
        accessibilityLabel={label}
        className={`h-full min-w-0 flex-1 rounded-xl active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        {body}
      </Pressable>
    )
  }
  return (
    <View accessible role={Platform.OS === 'web' ? 'img' : undefined} accessibilityLabel={label} className="h-full min-w-0 flex-1">
      {body}
    </View>
  )
}

/** The week: seven poles on a shelf. `drop` lets today's plates fall on, once, after a workout. */
export function Rack({ days, today, size, drop = false }: { days: RackDay[]; today: string; size: ReturnType<typeof rackSize>; drop?: boolean }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const most = Math.max(16, ...days.map((d) => d.groups.reduce((a, b) => a + b, 0)))
  const pitch = Math.max(RACK_PLATE.minPitch, Math.min(RACK_PLATE.pitch, size.stack / most))
  return (
    <View testID="home-rack" role="group" aria-label={t('home.thisWeek.title')} className="-mx-1 flex-row" style={{ height: size.height }}>
      <LinearGradient
        colors={PLANK}
        style={{ position: 'absolute', left: 4, right: 4, bottom: 36, height: 12, borderRadius: 6 }}
      />
      {days.map((d) => <Day key={d.day} entry={d} today={d.day === today} pitch={pitch} drop={drop && d.day === today} />)}
    </View>
  )
}
