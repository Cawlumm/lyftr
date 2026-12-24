import { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight } from './icons'
import { useTheme } from '../../theme/useTheme'
import { Card } from './Card'
import { interactive, PRESS } from './interaction'
import { linkProps } from './link'

interface Props {
  href: string
  onPress: () => void
  /** The link's accessible name: what the card opens. */
  label: string
  children: ReactNode
  /** Buttons beside the content, outside the link. */
  actions?: ReactNode
  /** A line on the page, without the card around it. */
  plain?: boolean
}

// The web form of a list card that opens a page. A link cannot hold the card's own buttons (a
// button inside an <a> is invalid and axe flags it), so the link is laid over the whole card
// and the buttons sit above it as siblings: the "pseudo-content trick" from
// https://inclusive-components.design/cards/. The content lets clicks through to the link.
export function LinkCard({ href, onPress, label, children, actions, plain = false }: Props) {
  const { colors } = useTheme()
  const Frame = plain ? View : Card
  return (
    <Frame {...(plain ? {} : { row: true })} className={`group flex-row items-center gap-3 ${plain ? 'min-h-[60px]' : ''}`}>
      <Pressable
        {...linkProps(href, onPress)}
        accessibilityLabel={label}
        style={StyleSheet.absoluteFill}
        // The overlay is the only pressable, so a scale (PRESS.card) would move an invisible
        // layer; the pressed state is a tint on it, under the content, instead.
        className={`rounded-xl ${PRESS.row} ${interactive('hover:bg-surface-muted/50', { inset: true })}`}
      />
      <View style={{ pointerEvents: 'none' }} className="flex-1 flex-row items-center gap-3">
        {children}
      </View>
      {actions}
      <View style={{ pointerEvents: 'none' }}>
        <ChevronRight size={16} color={colors.txMuted} />
      </View>
    </Frame>
  )
}
