import { Image, Platform, Pressable, Text, View } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import { formatDay, useTranslation } from '@lyftr/shared'
import { Icon, interactive, linkProps } from '../ui'
import { CloudOff } from '../ui/icons'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'
import { RACK_MOTION } from '../../theme/lyftrMotion'
import { PLANNED_OPACITY, RACK_COLOURS, RACK_PLATE } from './rackArt'
import type { RackDay } from './week'

const SHELF = 48
// The plank and the peg, from the board.
const INK = {
  light: { plank: ['#4A66B8', '#2C4488'], peg: ['#FFFFFF', '#BCCEDF'] },
  dark: { plank: ['#4A66B8', '#2C4488'], peg: ['#EAF7FF', '#8FA6C4'] },
} as const

export const rackSize = ({ wide, short }: { wide: boolean; short: boolean }) =>
  wide ? { height: 280, stack: 214 } : short ? { height: 172, stack: 108 } : { height: 236, stack: 170 }

function Peg({ bottom, height, ink }: { bottom: number; height: number; ink: readonly [string, string] }) {
  return (
    <LinearGradient
      colors={ink}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={{ position: 'absolute', alignSelf: 'center', bottom, height, width: 7, borderTopLeftRadius: 4, borderTopRightRadius: 4 }}
    />
  )
}

function Day({ entry, today, pitch, drop }: { entry: RackDay; today: boolean; pitch: number; drop: boolean }) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const theme = isDark ? 'dark' : 'light'
  const ink = INK[theme]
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
  // The peg stands behind what is on it; behind a planned stack only its tip shows, above the pile.
  const behind = plates.length === 0 ? 26 : solid > 0 ? solid * pitch + 26 : 0
  const at = (i: number) => ({ position: 'absolute', alignSelf: 'center', bottom: SHELF - 3 + i * pitch, width: '100%', maxWidth: RACK_PLATE.width, height }) as const

  const sets = t('common.count.sets', { count: plates.length })
  const day = today ? t('common.day.today') : formatDay(entry.day, 'weekdayLong')
  const label = entry.how === 'done' ? t(entry.queued ? 'home.rack.doneQueued' : 'home.rack.done', { day, sets })
    : entry.how === 'none' ? t('home.rack.none', { day }) : t('home.rack.planned', { day, sets })

  const body = (
    <>
      {behind ? <Peg bottom={SHELF} height={behind} ink={ink.peg} /> : null}
      {plates.slice(0, solid).map((p, i) => (
        <Animated.View key={drop ? `drop${i}` : i} entering={drop ? FadeInUp.delay(i * RACK_MOTION.stepMs).duration(RACK_MOTION.ms) : undefined} style={at(i)}>
          <Image source={RACK_PLATE.image[p.colour]} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
        </Animated.View>
      ))}
      {solid < plates.length ? (
        <View
          pointerEvents="none"
          needsOffscreenAlphaCompositing
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: PLANNED_OPACITY[theme][entry.how === 'later' ? 'later' : 'plan'] }}
        >
          {plates.slice(solid).map((_, i) => (
            <View key={i} style={at(solid + i)}>
              <Image source={RACK_PLATE.planned[theme]} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
            </View>
          ))}
        </View>
      ) : null}
      {plates.length ? <Peg bottom={SHELF + top + 3} height={17} ink={ink.peg} /> : null}
      {entry.queued ? (
        <View style={{ position: 'absolute', alignSelf: 'center', bottom: SHELF + top + 22 }}>
          <Icon icon={CloudOff} size="md" color={colors.txSecondary} />
        </View>
      ) : null}
      <View className="absolute bottom-0 left-0 right-0 h-[32px] items-center justify-center">
        <View className={`h-[28px] min-w-[28px] items-center justify-center rounded-full px-1 ${today ? 'bg-cta' : ''}`}>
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

/** The week: seven pegs on a shelf. `drop` lets today's plates fall on, once, after a workout. */
export function Rack({ days, today, size, drop = false }: { days: RackDay[]; today: string; size: ReturnType<typeof rackSize>; drop?: boolean }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const most = Math.max(16, ...days.map((d) => d.groups.reduce((a, b) => a + b, 0)))
  const pitch = Math.max(RACK_PLATE.minPitch, Math.min(RACK_PLATE.pitch, size.stack / most))
  return (
    <View testID="home-rack" role="group" aria-label={t('home.thisWeek.title')} className="-mx-1 flex-row" style={{ height: size.height }}>
      <LinearGradient
        colors={INK[isDark ? 'dark' : 'light'].plank}
        style={{ position: 'absolute', left: 4, right: 4, bottom: 36, height: 12, borderRadius: 6 }}
      />
      {days.map((d) => <Day key={d.day} entry={d} today={d.day === today} pitch={pitch} drop={drop && d.day === today} />)}
    </View>
  )
}
