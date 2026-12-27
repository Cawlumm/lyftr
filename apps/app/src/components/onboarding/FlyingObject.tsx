import { useLayoutEffect, useRef } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import type { ObjectKey } from '../ui/objects'
import type { PartIndex } from '../ui/lyftrBar/shape'
import { useArriving } from '../ui/Arrive'
import { OptionObject } from './OptionObject'
import { useStage, type ViewNode } from './stage'

export const DAYS_ORIGIN = 'days'

// Known before the stage looks for it, which is as soon as the step has mounted.
function useOrigin(id: string, objectKey: ObjectKey, size: number) {
  const origins = useStage()?.origins
  const arriving = useArriving()
  const node = useRef<ViewNode>(null)
  useLayoutEffect(() => {
    if (!origins) return
    const origin = { node, objectKey, size, arriving }
    origins.set(id, origin)
    return () => {
      if (origins.get(id) === origin) origins.delete(id)
    }
  }, [origins, id, objectKey, size, arriving])
  return node
}

// A card's object that can leave for the bar: `id` names the answer it stands for, `part` the place
// it takes. While it is away its card is empty.
export function FlyingObject({ id, part, objectKey, size }: { id: string; part: PartIndex; objectKey: ObjectKey; size: number }) {
  const stage = useStage()
  const node = useOrigin(id, objectKey, size)
  const p = stage?.parts[part].p
  const kind = stage?.parts[part].kind
  const away = stage?.flights[part].id
  const style = useAnimatedStyle(() => ({ opacity: away && kind && p && away.value === id && kind.value === 1 && p.value > 0 ? 0 : 1 }))
  return (
    <Animated.View ref={node} collapsable={false} style={[{ width: size, height: size }, style]}>
      <OptionObject objectKey={objectKey} size={size} />
    </Animated.View>
  )
}

// The days have no object of their own: with only days picked, a calendar rises from their row.
export function DaysOrigin() {
  const node = useOrigin(DAYS_ORIGIN, 'calendar-check', 60)
  return <View ref={node} collapsable={false} pointerEvents="none" style={{ position: 'absolute', left: '30%', top: 40, width: 60, height: 60 }} />
}
