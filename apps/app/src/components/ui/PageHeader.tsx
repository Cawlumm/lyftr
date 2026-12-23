import { ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { ArrowLeft } from './icons'
import { IconButton } from './IconButton'
import { AppText } from './Typography'

interface Props {
  /** Left off on a detail page whose hero card holds the H1: the row is then back and action. */
  title?: string
  /** Clamp the title to this many lines; for a title from data (an exercise name), not copy. */
  titleLines?: number
  /** One quiet line. A node is drawn as it is. */
  subtitle?: ReactNode
  action?: ReactNode
  /** The one back pattern; `label` is the accessibility label ("Back to Programs"). */
  back?: { onPress: () => void; label: string }
}

// The head of a page. Without `back` it is a tab's: the large title, the action beside it. With
// `back` the page stands behind a tab: back on its own 44pt row, at the same height on every such
// page, then the title at one size, then one quiet line.
export function PageHeader({ title, titleLines, subtitle, action, back }: Props) {
  // A long one-word title ("Entrenamientos") would break mid-word beside its action on a small phone.
  const narrow = useWindowDimensions().width < 360
  const tabTitle = narrow ? 'text-[34px] leading-[37px]' : 'text-[40px] leading-[43px]'
  const heading = title ? (
    <AppText variant="title" numberOfLines={titleLines} className={back ? 'text-[30px] leading-[35px]' : tabTitle}>{title}</AppText>
  ) : null
  const line = typeof subtitle === 'string' && subtitle
    ? <AppText variant="caption" className={title ? 'mt-0.5' : ''}>{subtitle}</AppText>
    : subtitle || null
  if (back) {
    return (
      <View>
        <View testID="back-row" className="min-h-11 flex-row items-center justify-between gap-3 pt-2">
          <View className="-ml-2">
            <IconButton icon={ArrowLeft} label={back.label} onPress={back.onPress} variant="ghost" size="md" />
          </View>
          {action ? <View className="flex-row items-center">{action}</View> : null}
        </View>
        {heading || line ? <View className="mt-2">{heading}{line}</View> : null}
      </View>
    )
  }
  return (
    <View className="flex-row items-center gap-3">
      <View className="min-w-0 flex-1">
        {heading}
        {line}
      </View>
      {action ? <View>{action}</View> : null}
    </View>
  )
}
