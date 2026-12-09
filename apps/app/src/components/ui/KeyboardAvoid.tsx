import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, TextInput } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Whether the soft keyboard is up. On Android, Back hides it without blurring the field, which
// then keeps its caret and focus; blur it so the next tap on that field opens the keyboard again.
export function useKeyboardUp() {
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'web') return
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true))
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      setUp(false)
      if (!ios) TextInput.State.currentlyFocusedInput()?.blur()
    })
    return () => { show.remove(); hide.remove() }
  }, [])
  return up
}

// Gives way to the keyboard: shrinks to the space above it, so a scroll inside keeps the focused
// row in view and a footer stays above it. KeyboardAvoidingView measures itself from its parent;
// on edge-to-edge Android that starts under the status bar, hence the offset (measured on
// Android 16). The one implementation: FormPage and the workout screens both use it.
export function KeyboardAvoid({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}>
      {children}
    </KeyboardAvoidingView>
  )
}
