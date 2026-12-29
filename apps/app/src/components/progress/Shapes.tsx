import { Image, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '../../theme/useTheme'
import { PLANK } from '../dashboard/rackArt'
import { Pole } from '../ui/objects/steel'
import { BAR, SHELF_INK } from './liftArt'
import type { Shape } from './liftLayout'

/** A list of rack shapes as views. */
export function Shapes({ shapes }: { shapes: Shape[] }) {
  const { isDark } = useTheme()
  return (
    <>
      {shapes.map((s, i) => {
        const at = { position: 'absolute', left: s.x, top: s.y, width: s.w, height: s.h } as const
        if ('image' in s) {
          return (
            <View key={i} style={[at, s.flip ? { transform: [{ scaleX: -1 }] } : null]}>
              <Image source={s.image} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
            </View>
          )
        }
        if (s.fill === 'pole') return <Pole key={i} style={at} />
        const colors = s.fill === 'bar' ? BAR[isDark ? 'dark' : 'light'] : ([SHELF_INK, PLANK[1]] as const)
        return <LinearGradient key={i} colors={colors} style={[at, { borderRadius: s.r ?? 0 }]} />
      })}
    </>
  )
}
