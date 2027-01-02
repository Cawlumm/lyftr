import { useCallback, useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import type { MascotPose } from '../ui/brand'
import { takeJoke } from './jokes'
import { TAP_AGAIN_MS, tapMove } from './mood'
import type { Play } from './Mascot'

/**
 * What he answers a tap with. `toward`: the side of him that was touched, -1 to 1. `joking`: the pose
 * he is in where a tap may be answered with a joke, once a visit.
 */
export function useTaps(joking?: MascotPose): [Play | null, (toward: number) => void] {
  const { t } = useTranslation()
  const [play, setPlay] = useState<Play | null>(null)
  const taps = useRef({ n: 0, at: 0, key: 0 })
  const tap = useCallback((toward: number) => {
    const now = Date.now()
    const was = taps.current
    taps.current = { n: now - was.at < TAP_AGAIN_MS ? was.n + 1 : 1, at: now, key: was.key + 1 }
    haptic.tap()
    const joke = joking ? takeJoke(joking) : null
    if (joke) AccessibilityInfo.announceForAccessibility(t('mascot.joke'))
    setPlay({ move: tapMove(taps.current.n), joke: joke ?? undefined, key: `tap${taps.current.key}`, toward: Math.max(-1, Math.min(1, toward)) })
  }, [joking, t])
  return [play, tap]
}
