import { ReactNode } from 'react'
import { View } from 'react-native'
import { ArrowLeft } from './icons'
import { IconButton } from './IconButton'
import { AppText } from './Typography'

interface Props {
  /** Left off on a detail page whose hero card holds the H1: the row is then back and action. */
  title?: string
  /** Clamp the title to this many lines; for a title from data (an exercise name), not copy. */
  titleLines?: number
  subtitle?: string
  action?: ReactNode
  /** The one back pattern; `label` is the accessibility label ("Back to Programs"). */
  back?: { onPress: () => void; label: string }
}

// Mirrors web ui/PageHeader: display-font title, optional subtitle, right-aligned
// action slot (typically an IconButton).
export function PageHeader({ title, titleLines, subtitle, action, back }: Props) {
  return (
    <View className="flex-row items-center gap-3">
      {back ? <IconButton icon={ArrowLeft} label={back.label} onPress={back.onPress} variant="ghost" size="md" /> : null}
      <View className="min-w-0 flex-1">
        {title ? <AppText variant="title" numberOfLines={titleLines}>{title}</AppText> : null}
        {subtitle ? (
          <AppText variant="caption" color="muted" className={title ? 'mt-0.5' : ''}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {action ? <View>{action}</View> : null}
    </View>
  )
}
