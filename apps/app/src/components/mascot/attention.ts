// What the signed-out screens' fields tell him, straight to the UI thread: a render from a field's own
// focus would blur it again (see ui/Field).
import { makeMutable } from 'react-native-reanimated'
import { typingLook } from './mood'

export const attention = {
  /** 0 not looking at a field, 1 looking. */
  on: makeMutable(0),
  x: makeMutable(0),
  /** 0 open, 1 shut (a password), 2 half open (a password that is shown). */
  shy: makeMutable(0),
}

export function watchField(length: number, secret: boolean, shown: boolean) {
  attention.on.value = 1
  attention.x.value = typingLook(length)
  attention.shy.value = secret ? (shown ? 2 : 1) : 0
}

export function leaveField() {
  attention.on.value = 0
  attention.shy.value = 0
}
