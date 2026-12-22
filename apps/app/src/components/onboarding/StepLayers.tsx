import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { HIDDEN } from '../ui/hidden'
import { STEP_MOTION as M } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { LayerContext, type Layer } from '../ui/Arrive'

// Long enough for the leaving step to have faded, whatever it was doing.
const GONE_MS = Math.max(M.out.ms, M.reduced.outMs, M.chromeOutMs) + 40

export interface StepInfo {
  /** Names the step; a new one moves the old one out. */
  id: string
  /** Its place in the flow, so the move knows which way it goes. */
  order: number
  /** It has a header and a button of its own (Building has neither). */
  chrome: boolean
  /** Every visit is a new one, even while the last is still leaving. */
  anew?: boolean
}

interface Entry {
  key: string
  layer: Layer
  element: ReactNode
}

// The step on screen and, for as long as it takes to fade, the one before it. The new step is live
// from its first frame; the old one is a picture: no touches, nothing for a screen reader. Coming
// back to a step that is still leaving picks it up where it is.
export function StepLayers({ step, quiet, arrives, delay, children }: { step: StepInfo; quiet: boolean; /** The very first step arrives too, rather than being there already. */ arrives: boolean; delay: number; children: ReactElement }) {
  const { reduced } = useMotion()
  const [now, setNow] = useState<{ step: StepInfo; key: string; layer: Layer }>(() => ({ step, key: step.id, layer: { leaving: false, dir: 1, quiet: false, arrives, delay: 0, keepsChrome: false } }))
  const [before, setBefore] = useState<Entry | null>(null)
  const shown = useRef(children)
  const visits = useRef(0)

  if (step.id !== now.step.id) {
    const dir = step.order >= now.step.order ? 1 : -1
    const keepsChrome = step.chrome && now.step.chrome
    setBefore({ key: now.key, element: shown.current, layer: { leaving: true, dir, quiet, arrives: false, delay: 0, keepsChrome } })
    setNow({ step, key: step.anew ? `${step.id}#${++visits.current}` : step.id, layer: { leaving: false, dir, quiet, arrives: true, delay: reduced ? 0 : delay, keepsChrome } })
  }
  useLayoutEffect(() => {
    shown.current = children
  })
  useEffect(() => {
    if (!before) return
    const t = setTimeout(() => setBefore(null), GONE_MS)
    return () => clearTimeout(t)
  }, [before])

  const old = before && before.key !== now.key ? before : null
  return (
    <>
      {old ? <LayerView key={old.key} layer={old.layer}>{old.element}</LayerView> : null}
      <LayerView key={now.key} layer={now.layer}>{children}</LayerView>
    </>
  )
}

function LayerView({ layer, children }: { layer: Layer; children: ReactNode }) {
  const value = useMemo(() => layer, [layer])
  return (
    <LayerContext.Provider value={value}>
      <View style={StyleSheet.absoluteFill} pointerEvents={layer.leaving ? 'none' : 'auto'} {...(layer.leaving ? HIDDEN : null)}>
        {children}
      </View>
    </LayerContext.Provider>
  )
}
