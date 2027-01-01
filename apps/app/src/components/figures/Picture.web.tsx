import { Image, type ImageStyle, type StyleProp } from 'react-native'
import type { ImageProps } from 'expo-image'

// A browser moves an AVIF or WebP by itself, so the web export does without expo-image.
export const Picture = ({ testID, source, placeholder, onError, style, accessible, accessibilityRole, accessibilityLabel }: ImageProps) => (
  <Image {...{ testID, accessible, accessibilityRole, accessibilityLabel }} source={source as number} defaultSource={placeholder as number | undefined}
    resizeMode="contain" onError={() => onError?.({ error: '' })} style={style as StyleProp<ImageStyle>} />
)
