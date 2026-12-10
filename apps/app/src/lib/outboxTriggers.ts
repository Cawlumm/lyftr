import { AppState } from 'react-native'

// Native: the app coming back to the front. There is no NetInfo and no background task.
export const isForeground = () => AppState.currentState === 'active'

export const onForeground = (cb: () => void): (() => void) => {
  const sub = AppState.addEventListener('change', (state) => { if (state === 'active') cb() })
  return () => sub.remove()
}
