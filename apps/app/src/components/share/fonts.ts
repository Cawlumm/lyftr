import { Outfit_700Bold } from '@expo-google-fonts/outfit/700Bold'
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium'
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold'
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold'

// The type of a picture to send, by the names app/_layout.tsx loads. Each name is one weight, so a
// text takes no fontWeight with it: that would thicken it a second time.
export const SHARE_FONT = {
  display: 'Outfit_700Bold',
  body: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const

/** The files behind those names: the web's PNG has to carry them inside it. */
export const SHARE_FONT_FILES: Record<string, number> = {
  Outfit_700Bold, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
}
