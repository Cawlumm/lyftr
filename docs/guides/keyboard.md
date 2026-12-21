# Keyboard

**The rule: a screen gives way to the keyboard through `KeyboardAvoid`, and nothing else measures the keyboard.**

- **Single point of truth: `apps/app/src/components/ui/KeyboardAvoid.tsx`** — `KeyboardAvoid` (FormPage, the workout screens and the auth stack all use it), `useKeyboardUp`, and `KeyboardRoot`, mounted once in `app/_layout.tsx`.
- On Android it is `react-native-keyboard-controller`, which follows the IME frame by frame. The library is imported in exactly one file, `ui/keyboardController.android.tsx`; `ui/keyboardController.tsx` gives iOS and web React Native's own view, so the web export does not carry the library. A second import anywhere else puts it in the web bundle.
- iOS is unchanged on purpose: nobody could check it on an iPhone when the library came in. Move it in that same file, after a device pass.

## Gotchas

- **The provider is told the app is edge to edge** (`preserveEdgeToEdge`, both bars translucent). Its own detection misses it in Expo Go and paints the status and navigation bars black.
- **The status-bar offset stays.** The view measures itself from its parent, which on edge-to-edge Android starts under the status bar; without `keyboardVerticalOffset` the sticky action sits behind the keyboard. `automaticOffset` did not fix it (Android 16). A screen that starts at the very top of the window passes `fullBleed`.
