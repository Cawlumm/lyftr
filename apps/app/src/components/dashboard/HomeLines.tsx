import { Pressable, View } from 'react-native'
import { AppText, Button, Icon, interactive, linkProps } from '../ui'
import { ChevronRight, Plus, type LucideIcon } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { Notice } from '../ui/Notice'

// One figure on one line: what it is, how it stands, and the quick way to add to it.
export function FigureLine({ value, unit, note, label, href, onOpen, add }: {
  value: string
  unit: string
  note?: string
  /** Said for the whole line: what the figure is and what it reads. */
  label: string
  href: string
  onOpen: () => void
  add: { label: string; onPress: () => void }
}) {
  const { colors } = useTheme()
  return (
    <View className="min-h-[66px] flex-row items-center gap-2 border-t border-surface-border py-2">
      <Pressable
        {...linkProps(href, onOpen)}
        accessibilityLabel={label}
        // A wrapping row packs its lines at the top unless told otherwise.
        style={{ alignContent: 'center' }}
        className={`min-h-[50px] min-w-0 flex-1 flex-row flex-wrap items-center justify-between gap-x-3 rounded-xl ${PRESS.row} ${interactive('hover:opacity-80', { inset: true })}`}
      >
        <View className="flex-row items-baseline gap-1.5">
          <AppText variant="heading" role={undefined} className="text-[23px] leading-[29px]" style={{ fontVariant: ['tabular-nums'] }}>{value}</AppText>
          <AppText variant="caption">{unit}</AppText>
        </View>
        {note ? <AppText variant="caption" style={{ fontVariant: ['tabular-nums'] }}>{note}</AppText> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={add.label}
        onPress={add.onPress}
        className={`-mr-[10px] h-[44px] w-[44px] items-center justify-center rounded-full ${PRESS.control} ${interactive('hover:bg-surface-muted')}`}
      >
        <Icon icon={Plus} size="lg" color={colors.teal} />
      </Pressable>
    </View>
  )
}

/** The way in to something not tracked yet. No figures: a target nobody chose is not theirs. */
export function TrackLine({ icon, title, onPress }: { icon: LucideIcon; title: string; onPress: () => void }) {
  const { colors, accent } = useTheme()
  return (
    <Pressable
      testID="home-track"
      accessibilityRole="button"
      onPress={onPress}
      className={`min-h-[66px] flex-row items-center gap-3 border-t border-surface-border py-2 ${PRESS.row} ${interactive('hover:bg-surface-muted/50', { inset: true })}`}
    >
      <Icon icon={icon} size="lg" color={accent} />
      <AppText variant="bodySemibold" className="min-w-0 flex-1">{title}</AppText>
      <Icon icon={ChevronRight} size="md" color={colors.txSecondary} />
    </Pressable>
  )
}

/** Two ways in on one row, where the page has something else to show. */
export function TrackHalves({ items }: { items: readonly { icon: LucideIcon; title: string; onPress: () => void }[] }) {
  const { accent } = useTheme()
  return (
    <View className="mt-3 flex-row border-t border-surface-border">
      {items.map((item) => (
        <Pressable
          key={item.title}
          testID="home-track"
          accessibilityRole="button"
          onPress={item.onPress}
          className={`min-h-[56px] flex-1 flex-row items-center justify-center gap-2 px-2 py-2 ${PRESS.row} ${interactive('hover:bg-surface-muted/50', { inset: true })}`}
        >
          <Icon icon={item.icon} size="lg" color={accent} />
          <AppText variant="bodySemibold" className="shrink">{item.title}</AppText>
        </Pressable>
      ))}
    </View>
  )
}

/** One part of the page that did not come, said where it would have been. */
export function MissingLine({ text, retry, onRetry }: { text: string; retry: string; onRetry: () => void }) {
  return <Notice alert className="my-1.5 min-h-[60px]" title={text} action={{ label: retry, onPress: onRetry }} />
}
