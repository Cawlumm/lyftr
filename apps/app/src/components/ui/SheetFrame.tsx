import type { ReactNode } from 'react'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'

// Native half of the Sheet's frame; SheetFrame.web.tsx is the browser's. On a phone the sheet
// is always a bottom sheet, and the scrim and surface are Pressables so a tap on the surface
// is swallowed instead of reaching the scrim. Neither is an accessibility element: on iOS an
// accessible parent is one leaf, and VoiceOver (and a test driver) could not reach the buttons
// inside it. The sheet's own close button and the system's dismiss gesture close it for them.

export const useSheetDialog = () => false

export const dialogA11y = (_labelledBy?: string, _describedBy?: string) => ({})

export function SheetBackdrop({ onClose, children }: { onClose: () => void; dialog: boolean; children: ReactNode }) {
  return (
    <Pressable accessible={false} className="flex-1 justify-end" onPress={onClose}>
      {children}
    </Pressable>
  )
}

export function SheetSurface({ className, style, children }: { className: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable accessible={false} onPress={(e) => e.stopPropagation()} style={style} className={className}>
      {children}
    </Pressable>
  )
}
