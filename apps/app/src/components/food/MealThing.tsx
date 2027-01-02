import { Image } from 'react-native'

// What stands on the day's table for each meal: a marker for the meal, not a claim about a food
// (that is ui/FoodContainer). The widest has to fit MealRow's column, or the page's edge cuts it.
const THINGS = {
  breakfast: { art: require('../../../assets/food/th-cup.webp'), ratio: 226 / 252, width: 56 },
  lunch: { art: require('../../../assets/food/th-bowl.webp'), ratio: 172 / 288, width: 74 },
  dinner: { art: require('../../../assets/food/th-plate.webp'), ratio: 134 / 336, width: 80 },
  snacks: { art: require('../../../assets/food/th-packet.webp'), ratio: 236 / 186, width: 38 },
}

export function MealThing({ meal, scale = 1 }: { meal: keyof typeof THINGS; scale?: number }) {
  const { art, ratio, width } = THINGS[meal]
  return <Image testID="meal-thing" source={art} accessible={false} alt="" style={{ width: width * scale, height: width * scale * ratio }} resizeMode="contain" />
}
