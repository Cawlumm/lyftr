import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Whether the soft keyboard is up.
export function useKeyboardUp() {
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'web') return
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true))
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setUp(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  return up
}

// Gives way to the keyboard: shrinks to the space above it, so a scroll inside keeps the focused
// row in view and a footer stays above it. KeyboardAvoidingView measures itself from its parent;
// on edge-to-edge Android that starts under the status bar, hence the offset (measured on
// Android 16). The one implementation: FormPage and the workout screens both use it.
// `androidOnly`: for a long list whose ScrollView keeps iOS's automaticallyAdjustKeyboardInsets,
// which also scrolls the focused row into view there (padding alone only shrinks the viewport).
// `fullBleed`: for a screen that itself starts at the very top of the window, behind the status
// bar (the auth hero), where that offset would leave a status-bar-high gap above the keyboard.
export function KeyboardAvoid({ children, androidOnly = false, fullBleed = false }: { children: ReactNode; androidOnly?: boolean; fullBleed?: boolean }) {
  const insets = useSafeAreaInsets()
  const on = Platform.OS === 'android' || (!androidOnly && Platform.OS === 'ios')
  return (
    <KeyboardAvoidingView className="flex-1" behavior={on ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'android' && !fullBleed ? insets.top : 0}>
      {children}
    </KeyboardAvoidingView>
  )
}
