import { useEffect, useRef, type ReactNode } from 'react'
import { BackHandler } from 'react-native'
import { usePathname } from 'expo-router'
import Animated, { FadeOut } from 'react-native-reanimated'

// The native gym overlay fills the active screen. The tab bar is away while it is up, so the arrow at
// its top is the way out of a running session, and Android's back does the same.
// GymFrame.web.tsx is the browser's modal dialog.
export function GymFrame({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const focused = usePathname() === '/workouts/active'
  const close = useRef(onClose)
  close.current = onClose
  // Only while this screen is on top: a page opened over the workout keeps its own back.
  useEffect(() => {
    if (!focused) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close.current(); return true })
    return () => sub.remove()
  }, [focused])
  return (
    // Soft dissolve on exit (finish / discard / minimize) instead of a hard cut — the overlay
    // fades as the navigation settles underneath. Exit-only; entering is the route push.
    <Animated.View exiting={FadeOut.duration(160)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}>
      {children}
    </Animated.View>
  )
}
