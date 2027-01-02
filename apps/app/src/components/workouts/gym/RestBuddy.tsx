import { View } from 'react-native'
import { IDLE, Mascot, MOOD, restMood, type Play } from '../../mascot'

const SIZE = 56
const PEEK: Play = { move: 'peek', key: 'peek' }
const RISE: Play = { move: 'rise', key: 'rise' }

/**
 * He rests when the lifter does, in the room left of the clock: asleep, one look near the end, up when
 * it is over. It takes no place of its own and no touches; where the strip has no room he is left out.
 */
export function RestBuddy({ left, done = false }: { left: number; done?: boolean }) {
  const rest = restMood(left, done)
  return (
    <View testID="gym-rest-buddy" pointerEvents="none" style={{ position: 'absolute', left: -4, top: '50%', marginTop: -SIZE / 2 }}>
      {rest === 'up'
        ? <Mascot key="up" pose="mascotLookup" size={SIZE} play={RISE} />
        : <Mascot key="rest" pose="mascotRest" size={SIZE} idle={IDLE.asleep} mood={MOOD.asleep} play={rest === 'peek' ? PEEK : null} />}
    </View>
  )
}
