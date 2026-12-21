import { useEffect } from 'react'
import { BackHandler, Platform } from 'react-native'

// Android's back button does what the step's chevron does. With no handler it keeps the system's
// own behaviour, which leaves the app, as on any first screen. Android only: react-native-web logs an error for
// the call.
export function useHardwareBack(onBack: (() => void) | undefined) {
  useEffect(() => {
    if (!onBack || Platform.OS !== 'android') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack()
      return true
    })
    return () => sub.remove()
  }, [onBack])
}
