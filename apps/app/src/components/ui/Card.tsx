import { ReactNode } from 'react'
import { View, ViewProps } from 'react-native'

interface Props extends ViewProps {
  children: ReactNode
  className?: string
  /** A line in a list: no box, a hairline under it. */
  row?: boolean
}

// Card — raised surface with border. A list is rows on the page (`row`), not a card around each.
export function Card({ children, className = '', row = false, ...rest }: Props) {
  return (
    <View className={`${row ? 'border-b border-surface-border py-3' : 'bg-surface-raised border border-surface-border rounded-2xl p-4'} ${className}`} {...rest}>
      {children}
    </View>
  )
}
