import { Pressable, View } from 'react-native'
import { AppText, interactive, Tag } from '../ui'
import { ChevronRight, type LucideIcon } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { LoadedBar } from './finished/LoadedBar'

// The lines a workout is started from: a day or an earlier workout with its bar drawn under it, and
// the ways without one. "Start a workout" and "A workout you did" are lists of these.

interface Common { label: string; disabled?: boolean; onPress: () => void }

export function BarRow({ label, groups, tag, spoken, lead, disabled, onPress }: Common & {
  /** Working sets of each exercise, a plate for each. */
  groups: number[]
  /** The one line that is meant to be taken: larger, with what the bar holds in words. */
  lead?: boolean
  /** A short word beside the name. */
  tag?: string
  /** Said after the name, for what the bar shows. */
  spoken?: string
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      testID="bar-row"
      accessibilityRole="button"
      accessibilityLabel={[label, tag, spoken].filter(Boolean).join(', ')}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-[68px] flex-row items-center gap-2 border-b border-surface-border ${lead ? 'pb-4 pt-2' : 'py-2.5'} active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <AppText variant={lead ? 'title' : 'subheading'} role={undefined} numberOfLines={2} className="min-w-0 shrink">{label}</AppText>
          {tag ? <View className="shrink-0"><Tag label={tag} /></View> : null}
        </View>
        {lead && spoken ? <AppText variant="caption" color="secondary">{spoken}</AppText> : null}
        <LoadedBar small={!lead} lead={lead} groups={groups} />
      </View>
      <ChevronRight size={17} color={colors.txMuted} />
    </Pressable>
  )
}

export function IconRow({ icon: Glyph, label, disabled, onPress }: Common & { icon: LucideIcon }) {
  const { colors, accent } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`min-h-14 flex-row items-center gap-3 border-b border-surface-border py-2 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <Glyph size={20} color={accent} />
      <AppText variant="bodySemibold" numberOfLines={2} className="min-w-0 flex-1">{label}</AppText>
      <ChevronRight size={17} color={colors.txMuted} />
    </Pressable>
  )
}
