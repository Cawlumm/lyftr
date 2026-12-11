import type { ReactNode } from 'react'
import { KeyboardProvider as Provider } from 'react-native-keyboard-controller'

// Android's keyboard handling comes from react-native-keyboard-controller: it follows the IME
// frame by frame, where React Native's own view only jumped once the keyboard had settled.
export { KeyboardAvoidingView } from 'react-native-keyboard-controller'

// The app already draws edge to edge. Said outright because the library's own detection misses
// it in Expo Go and paints both system bars black.
export function KeyboardProvider({ children }: { children: ReactNode }) {
  return <Provider preserveEdgeToEdge statusBarTranslucent navigationBarTranslucent>{children}</Provider>
}
