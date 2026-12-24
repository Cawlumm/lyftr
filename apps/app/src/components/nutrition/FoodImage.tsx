import { useState } from 'react'
import { Image } from 'react-native'
import { foodThumbUrl } from '@lyftr/shared'

// Product photos from Open Food Facts, wherever one is shown it is credited (food/PhotoCredit).
//
// Many products have none, and a share of the rest never answer, so a picture that fails and one
// that was never there look the same: nothing. There is deliberately no onError and nothing
// standing in; the box keeps its size either way, so no row moves when a photo arrives.
//
// A row asks for OFF's 200px rendition; a large one for the 400 the search hands back.
export function FoodPhoto({ src, size, large = false, onLoad }: { src: string; size: number; large?: boolean; onLoad?: () => void }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <Image
      testID="food-photo"
      accessible={false}
      alt=""
      source={{ uri: large ? src : foodThumbUrl(src) }}
      onLoad={() => { setLoaded(true); onLoad?.() }}
      resizeMode="cover"
      style={{ width: size, height: size, borderRadius: size / 5, opacity: loaded ? 1 : 0 }}
    />
  )
}
