import { Image, Text, View } from 'react-native'
import { nameInitial } from '@lyftr/shared'
import { PLATE } from './objects/hues'

const FACE = require('../../../assets/lift/me-bright.webp')

/** Who is signed in: the first letter of the name on a plate. The name always stands beside it. */
export function NamePlate({ name, size }: { name: string; size: number }) {
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="items-center justify-center" style={{ width: size, height: size }}>
      <Image source={FACE} accessible={false} alt="" style={{ position: 'absolute', width: size, height: size }} />
      <Text allowFontScaling={false} className="font-display" style={{ fontSize: size * 0.42, color: PLATE.onFelt }}>{nameInitial(name)}</Text>
    </View>
  )
}
