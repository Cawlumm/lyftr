import type { ReactNode } from 'react'

// iOS and web keep React Native's own view: the web has no soft keyboard to avoid, and the iOS
// path is unchanged until someone can check it on an iPhone. Only the Android file imports
// react-native-keyboard-controller, so the web export does not carry it.
export { KeyboardAvoidingView } from 'react-native'

export function KeyboardProvider({ children }: { children: ReactNode }) {
  return <>{children}</>
}
