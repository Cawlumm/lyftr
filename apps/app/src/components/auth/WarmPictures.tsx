import { Image, Platform, View } from 'react-native'
import { WIDE } from '../progress/liftArt'
import { baseOf } from '../mascot/pictures'
import { HIDDEN } from '../ui/hidden'

// Home's first picture, read in while the app still starts: him and the plates he stands on.
const FIRST = [baseOf('mascotLookup'), ...WIDE]

/** Unseen. The web loads a page's pictures with the page. */
export function WarmPictures() {
  if (Platform.OS === 'web') return null
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} {...HIDDEN}>
      {FIRST.map((source, i) => <Image key={i} source={source} fadeDuration={0} style={{ position: 'absolute', width: 1, height: 1 }} />)}
    </View>
  )
}
