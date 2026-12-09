import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, TextInput } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export const BLUR_DELAY_MS = 150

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

// On Android, Back hides the keyboard without blurring the field, which then keeps its caret and
// focus; blur it so the next tap on that field opens the keyboard again. Some keyboards hide and
// show again when focus moves between fields of different types (decimal-pad to number-pad), so
// it blurs only if the keyboard is still down a moment later. iOS blurs through the Done bar.
export function useBlurOnKeyboardHide() {
  useEffect(() => {
    if (Platform.OS !== 'android') return
    let later: ReturnType<typeof setTimeout> | undefined
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      clearTimeout(later)
      later = setTimeout(() => { if (!Keyboard.isVisible()) TextInput.State.currentlyFocusedInput()?.blur() }, BLUR_DELAY_MS)
    })
    return () => { hide.remove(); clearTimeout(later) }
  }, [])
}

// Gives way to the keyboard: shrinks to the space above it, so a scroll inside keeps the focused
// row in view and a footer stays above it. KeyboardAvoidingView measures itself from its parent;
// on edge-to-edge Android that starts under the status bar, hence the offset (measured on
// Android 16). The one implementation: FormPage and the workout screens both use it, and every screen inside it gets the Android blur.
// `androidOnly`: for a long list whose ScrollView keeps iOS's automaticallyAdjustKeyboardInsets,
// which also scrolls the focused row into view there (padding alone only shrinks the viewport).
export function KeyboardAvoid({ children, androidOnly = false }: { children: ReactNode; androidOnly?: boolean }) {
  const insets = useSafeAreaInsets()
  useBlurOnKeyboardHide()
  const on = Platform.OS === 'android' || (!androidOnly && Platform.OS === 'ios')
  return (
    <KeyboardAvoidingView className="flex-1" behavior={on ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}>
      {children}
    </KeyboardAvoidingView>
  )
}
