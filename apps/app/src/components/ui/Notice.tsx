import type { ReactNode } from 'react'
import { View } from 'react-native'
import { AppText } from './Typography'
import { Button } from './Button'
import { useNarrow } from '../../lib/useNarrow'

interface Props {
  icon?: ReactNode
  title: string
  /** A line under it, or several. */
  text?: string | readonly string[]
  action?: { label: string; onPress: () => void }
  /** Said by a screen reader as it comes. */
  alert?: boolean
  className?: string
}

// Something that did not come or still waits, with the way to ask again beside the words, or under them
// where a button beside would leave them a word to a line.
export function Notice({ icon, title, text, action, alert, className = '' }: Props) {
  const under = useNarrow() && !!action
  const lines = text == null ? [] : typeof text === 'string' ? [text] : text
  return (
    <View
      testID="notice"
      role={alert ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      className={`justify-center rounded-[20px] border border-surface-border bg-surface-raised py-2 pl-4 ${under ? 'pr-4' : `flex-row items-center gap-3 ${action ? 'pr-1' : 'pr-4'}`} ${className}`}
    >
      <View className={`flex-row items-center gap-3 ${under ? 'pt-1' : 'min-w-0 flex-1'}`}>
        {icon}
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{title}</AppText>
          {lines.map((line) => <AppText key={line} variant="caption">{line}</AppText>)}
        </View>
      </View>
      {action ? <Button size="sm" variant="ghost" title={action.label} onPress={action.onPress} className={under ? '-ml-3 self-start' : ''} /> : null}
    </View>
  )
}
