# Keyboard

## One pad for numbers

**The rule: a number a person types on a phone is typed on our pad; words are typed on the phone's keyboard.**

- **State: `ui/padState.ts`** — which number is typed, the first key replaces, what the next one is. **Views: `ui/Pad.tsx`** (`PadKeys`, `PadFoot`, `useFoot`). No screen keeps its own copy.
- A sheet or page: `usePad(order)`, give each `NumberLine` or `NumberBox` the pad and an `id`, put `PadFoot` under the scroll (`FormPage` takes `pad`), and close through `orAway`. The workout has `gym/useGymPad.ts`.
- The sheet's own button walks ("Next, reps"), then does its work. No second button, and never a focused field beside our keys on a phone (two pads stood on the screen). `inputMode` makes React Native ignore `showSoftInputOnFocus`, so the number is drawn.
- A screen reader, and a computer on the web, get a real field: Enter is the button, Escape puts away.
- Keys count on touch down, so overlapping thumbs lose no digit.
- Still the system keyboard: names, notes, search, sign-in, server address. No Done bar over it: a note sheet has its button under the field, and `PadFoot` / `FormPage` show "put away" beside it.

## Giving way to the phone's keyboard

**The rule: a screen gives way to the keyboard through `KeyboardAvoid`, and nothing else measures the keyboard.**

- **Single point of truth: `apps/app/src/components/ui/KeyboardAvoid.tsx`** — `KeyboardAvoid` (FormPage, the workout screens and the auth stack all use it), `useKeyboardUp`, and `KeyboardRoot`, mounted once in `app/_layout.tsx`.
- On Android it is `react-native-keyboard-controller`, which follows the IME frame by frame. The library is imported in exactly one file, `ui/keyboardController.android.tsx`; `ui/keyboardController.tsx` gives iOS and web React Native's own view, so the web export does not carry the library. A second import anywhere else puts it in the web bundle.
- iOS is unchanged on purpose: nobody could check it on an iPhone when the library came in. Move it in that same file, after a device pass.

## Gotchas

- **The provider is told the app is edge to edge** (`preserveEdgeToEdge`, both bars translucent). Its own detection misses it in Expo Go and paints the status and navigation bars black.
- **The status-bar offset stays.** The view measures itself from its parent, which on edge-to-edge Android starts under the status bar; without `keyboardVerticalOffset` the sticky action sits behind the keyboard. `automaticOffset` did not fix it (Android 16). A screen that starts at the very top of the window passes `fullBleed`.
