// The climb in small, for the Pro page: a step is passed, its dots light and he hops onto the next
// plate. The climb's own parts on its own clock, with nothing kept and nothing to press.
import { useEffect } from 'react'
import { Image, View } from 'react-native'
import { cancelAnimation, Easing, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { Fill, Hopper, Tick, toMascot } from './Climb'
import { GREY_PLATE, plateColor } from './climbArt'
import { tones } from './colors'
import { GoalBar, PLATE_SHAPE } from './GoalArt'
import { Trail } from './Trail'
import { timeline } from './walk'
import { stepsOf } from './words'

const FROM = 3
const TO = FROM + 1
const WALK = { kind: 'walk', from: FROM, fill: 0.7 } as const
const PLAY = { walk: WALK, id: 1, to: TO }
const LINE = timeline(WALK, TO, stepsOf('pullup'))
const [LEG] = LINE.legs
/** Under this height there is room for him and the two plates only. */
const WITH_GOAL = 210
const ROOMY = 136
const BAR = { width: 104, height: 40, top: 16, right: 14 }

export function ClimbPreview({ width, height, on, still }: { width: number; height: number; /** On show: it plays once. */ on: boolean; /** Where it ends, at once. */ still: boolean }) {
  const t = useSharedValue(still ? LINE.total : 0)
  useEffect(() => {
    if (still) { t.value = LINE.total; return }
    if (!on) return
    t.value = 0
    t.value = withDelay(PRO_MOTION.preview.leadMs, withTiming(LINE.total, { duration: LINE.total, easing: Easing.linear }))
    return () => cancelAnimation(t)
  }, [on, still, t])

  const goal = height >= WITH_GOAL
  const small = height < ROOMY
  const plateW = goal ? 96 : small ? 58 : 72
  const plateH = plateW * PLATE_SHAPE
  const him = goal ? 92 : small ? 48 : 62
  const low = { x: width * 0.52, y: height - plateH - (goal ? 14 : 8) }
  const high = { x: width * 0.1, y: low.y - plateH - (goal ? 28 : small ? 12 : 18) }
  const spot = (n: number) => (n <= FROM ? low : high)
  const plate = (n: number) => {
    const { x, y } = spot(n)
    return (
      <View key={n} style={{ position: 'absolute', left: x, top: y, width: plateW, height: plateH }}>
        <Image source={GREY_PLATE} resizeMode="contain" fadeDuration={0} style={{ width: plateW, height: plateH, opacity: 0.9 }} />
        {n === FROM
          ? <><Fill source={plateColor(n)} width={plateW} height={plateH} from={WALK.fill} to={1} span={LEG.fill} t={t} /><Tick span={LEG.check} t={t} /></>
          : <Fill source={plateColor(n)} width={plateW} height={plateH} from={0} to={0.35} span={LINE.settle} t={t} />}
      </View>
    )
  }
  return (
    <View style={{ width, height }}>
      <LinearGradient colors={[...tones(false).sky]} locations={[0, 0.6, 1]} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
      {goal ? (
        <>
          <Trail from={{ x: high.x + plateW + 8, y: high.y + plateH / 2 }} to={{ x: width - BAR.right - BAR.width / 2, y: BAR.top + BAR.height + 16 }} behind={false} t={t} isDark={false} />
          <View style={{ position: 'absolute', top: BAR.top, right: BAR.right, width: BAR.width }}><GoalBar height={BAR.height} /></View>
        </>
      ) : null}
      <Trail from={{ x: low.x + 6, y: low.y + 4 }} to={{ x: high.x + plateW / 2 + 12, y: high.y + plateH + 5 }} behind={false} span={LEG.dots} t={t} isDark={false} />
      {plate(FROM)}
      {plate(TO)}
      <Hopper size={him} at={(n) => toMascot(spot(n), plateW, him)} on={TO} line={LINE} play={PLAY} t={t} worn={[]} pose="mascotLookup" />
    </View>
  )
}
