import { ReactNode } from 'react'
import { Platform, StyleProp, View, ViewProps, ViewStyle } from 'react-native'

export type ColumnWidth = 'narrow' | 'medium' | 'default' | 'wide' | 'full'

const MAX_WIDTH: Record<ColumnWidth, string> = {
  narrow: 'max-w-xl',
  medium: 'max-w-2xl',
  default: 'max-w-3xl',
  wide: 'max-w-6xl',
  full: '',
}

interface Props extends Pick<ViewProps, 'role'> {
  children: ReactNode
  maxWidth?: ColumnWidth
  className?: string
}

export function ContentColumn({ children, maxWidth = 'default', className = '', role }: Props) {
  // The centring classes are added on web only, so a phone (and a native tablet) renders
  // exactly what it did before this component existed.
  const web = Platform.OS === 'web' ? `mx-auto w-full ${MAX_WIDTH[maxWidth]}` : ''
  return (
    <View role={role} className={`flex-1 px-5 ${web} ${className}`.replace(/  +/g, ' ')}>
      {children}
    </View>
  )
}

// Spread on a screen's vertical scroller. The column keeps the content at its max width, but a
// wheel or trackpad only scrolls what is under the pointer, so a scroller as narrow as the
// column leaves dead gutters either side of it. This widens the scroller to the whole row
// (margin out, padding back in) while its content box stays exactly the column. 50% is the
// column's own width and 50vw half the window, so the box grows by exactly the margin it takes
// back as padding (nothing moves at phone widths). --shell-inset is the web sidebar's width (set
// by Sidebar while it is mounted), which the content area is narrower than the window by.
// Native gets no style. calc() is not a DimensionValue, hence the cast.
export const scrollBleed: StyleProp<ViewStyle> =
  Platform.OS === 'web'
    ? ({
        marginHorizontal: 'calc(50% - 50vw + var(--shell-inset, 0px) / 2)',
        paddingHorizontal: 'calc(50vw - var(--shell-inset, 0px) / 2 - 50%)',
      } as unknown as ViewStyle)
    : undefined

/** The column's side padding, in px (px-5). */
export const GUTTER = 20

// For a page whose pictures run to the screen's edges. A native scroller cuts off what leaves it, so
// it takes the column's padding into its content; the web's is already as wide as the window.
export const edgeBleed: { style: StyleProp<ViewStyle>; pad: number } = Platform.OS === 'web'
  ? { style: scrollBleed, pad: 0 }
  : { style: { marginHorizontal: -GUTTER }, pad: GUTTER }
