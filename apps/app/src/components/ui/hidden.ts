import { Platform } from 'react-native'

// Spread on a decorative view: it and everything in it stay out of the accessibility tree.
export const HIDDEN =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const)
