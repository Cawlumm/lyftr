// Has the Pro page's prices and pictures there before it opens. Called where it can be opened next, and
// never at the start of the app.
import { useEffect } from 'react'
import { BRAND_IMAGES } from '../components/ui/brand'
import { preloadPictures } from '../components/onboarding/preloadArt'
import { goals } from './goals'
import { warmPrices } from '.'

export function warmProArt(): void {
  void preloadPictures('pro', [BRAND_IMAGES.mascotFlex, BRAND_IMAGES.mascotJump])
  void goals?.warmPreview()
}

export function useWarmPro(on: boolean): void {
  useEffect(() => {
    if (!on) return
    warmPrices()
    warmProArt()
  }, [on])
}
