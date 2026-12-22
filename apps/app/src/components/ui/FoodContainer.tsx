import { Image, Text, View, type ImageSourcePropType } from 'react-native'
import { foodContainer, type FoodContainerKind } from '@lyftr/shared'

// The thing an amount of food is served in, at the size a sheet shows it. Which one is decided by
// `foodContainer` in shared; a food it has nothing for draws nothing. What is inside is plain
// cream or pale blue, never a certain food. Silent to a screen reader: the number says the amount.

const TAG = require('../../../assets/food/tag-cream.webp')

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

export function FoodContainer({ food, full = 0.7, scale = 1, fit, letterOf }: {
  food: Parameters<typeof foodContainer>[0]
  /** How much of a full one the amount is, 0 to 1. A packet does not move. */
  full?: number
  scale?: number
  /** A square box to draw inside, for a list row; takes the place of `scale`. */
  fit?: number
  /** In a list, a food with no container is a felt tag with the first letter of this name. */
  letterOf?: string
}) {
  const kind = foodContainer(food)
  const silent = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true } as const
  if (!kind) {
    if (!letterOf || !fit) return null
    return (
      <View testID="food-letter" {...silent} style={{ width: fit, height: fit }} className="items-center justify-center">
        <Image source={TAG} accessible={false} alt="" style={{ position: 'absolute', width: fit * 0.9, height: fit * 0.9 }} />
        {/* The tag is cream in both themes. */}
        <Text allowFontScaling={false} className="font-display" style={{ fontSize: fit * 0.4, color: '#0B1B33' }}>{Array.from(letterOf.trim())[0]?.toUpperCase()}</Text>
      </View>
    )
  }
  const art = ART[kind]
  if (fit) scale = Math.min(fit / art.width, fit / art.height)
  const drawn = (
    <View
      testID={`food-${kind}`}
      {...silent}
      style={{ width: art.width * scale, height: art.height * scale, alignSelf: 'center' }}
    >
      {art.layers(Math.max(0, Math.min(1, full))).map((l, i) => (
        <Image key={i} source={l.source} resizeMode="stretch" style={{ position: 'absolute', left: l.left * scale, top: l.top * scale, width: l.width * scale, height: l.height * scale }} />
      ))}
    </View>
  )
  // A list row keeps one column for pictures, whatever the shape.
  return fit ? <View style={{ width: fit, height: fit }} className="items-center justify-center">{drawn}</View> : drawn
}
