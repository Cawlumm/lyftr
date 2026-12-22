import { ReactNode } from 'react'
import { View } from 'react-native'
import { AppText } from './Typography'

interface Props {
  /** The name of the group, a heading over its rows. */
  title?: string
  /** Muted helper text under the rows — for explaining a whole group. */
  footnote?: string
  children: ReactNode
  className?: string
}

// A settings section: a heading, its rows on the page (no card around them) and an optional
// footnote. `SettingsRow`s manage their own rhythm and hairline dividers.
export function SettingsGroup({ title, footnote, children, className = '' }: Props) {
  return (
    <View className={className}>
      {title ? (
        <AppText variant="subheading" className="mb-1 font-display text-[20px] leading-[25px]">
          {title}
        </AppText>
      ) : null}
      <View>{children}</View>
      {footnote ? (
        <AppText variant="caption" color="muted" className="mt-2">
          {footnote}
        </AppText>
      ) : null}
    </View>
  )
}
