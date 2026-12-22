import { Image, View, type ImageSourcePropType } from 'react-native'
import { foodContainer, type FoodContainerKind } from '@lyftr/shared'

// The thing an amount of food is served in, at the size a sheet shows it. Which one is decided by
// `foodContainer` in shared; a food it has nothing for draws nothing. What is inside is plain
// cream or pale blue, never a certain food. Silent to a screen reader: the number says the amount.

interface Layer { source: ImageSourcePropType; left: number; top: number; width: number; height: number }

const ART: Record<FoodContainerKind, { width: number; height: number; layers: (full: number) => Layer[] }> = {
  bowl: {
    width: 135, height: 85,
    layers: (full) => [
      { source: require('../../../assets/food/bowl-back.webp'), left: 0, top: 0, width: 135, height: 85 },
      // What is in it rises with the amount, behind the front of the bowl.
      { source: require('../../../assets/food/some.webp'), left: 14, top: 36 - 22 * full, width: 106, height: 40 },
      { source: require('../../../assets/food/bowl-front.webp'), left: 0, top: 0, width: 135, height: 85 },
    ],
  },
  cup: {
    width: 95, height: 86,
    layers: (full) => [
      { source: require('../../../assets/food/cup-back.webp'), left: 0, top: 0, width: 95, height: 86 },
      { source: require('../../../assets/food/drink.webp'), left: 10, top: 18 - 10 * full, width: 59, height: 18 },
      { source: require('../../../assets/food/cup-front.webp'), left: 0, top: 0, width: 95, height: 86 },
    ],
  },
  plate: {
    width: 180, height: 62,
    layers: (full) => [
      { source: require('../../../assets/food/plate.webp'), left: 0, top: 0, width: 180, height: 62 },
      // The helping grows from the plate's middle.
      { source: require('../../../assets/food/some.webp'), left: 90 - (115 * (0.5 + full / 2)) / 2, top: 36 - 36 * (0.45 + full * 0.55), width: 115 * (0.5 + full / 2), height: 36 * (0.45 + full * 0.55) },
    ],
  },
  packet: {
    width: 66, height: 84,
    layers: () => [{ source: require('../../../assets/food/packet.webp'), left: 0, top: 0, width: 66, height: 84 }],
  },
}

export function FoodContainer({ food, full = 0.7, scale = 1 }: {
  food: Parameters<typeof foodContainer>[0]
  /** How much of a full one the amount is, 0 to 1. A packet does not move. */
  full?: number
  scale?: number
}) {
  const kind = foodContainer(food)
  if (!kind) return null
  const art = ART[kind]
  return (
    <View
      testID={`food-${kind}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{ width: art.width * scale, height: art.height * scale, alignSelf: 'center' }}
    >
      {art.layers(Math.max(0, Math.min(1, full))).map((l, i) => (
        <Image key={i} source={l.source} resizeMode="stretch" style={{ position: 'absolute', left: l.left * scale, top: l.top * scale, width: l.width * scale, height: l.height * scale }} />
      ))}
    </View>
  )
}
