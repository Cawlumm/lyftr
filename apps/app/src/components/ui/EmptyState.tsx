import { ReactNode } from 'react'
import { Image, View } from 'react-native'
import { BRAND_IMAGES, type MascotPose } from './brand'
import type { LucideIcon } from './icons'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'

interface Props {
  icon: LucideIcon
  title: string
  subtitle?: string
  action?: ReactNode
  compact?: boolean
  /** What the mascot holds here; a `compact` one has no mascot. */
  pose?: MascotPose
}

const HIDDEN = { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, alt: '' }
const MASCOT = 150

// Nothing to show yet: the mascot, one line, one way on. `compact` is for a region inside a page,
// where the list's glyph stands in for him. Use this (not a bare Muted string) whenever a list has
// nothing to show.
export function EmptyState({ icon: Icon, title, subtitle, action, compact = false, pose = 'mascotPlate' }: Props) {
  const { colors } = useTheme()
  return (
    <View className={`items-center justify-center px-4 ${compact ? 'py-8' : 'py-6'}`}>
      {compact ? (
        <View className="mb-2 h-12 w-12 items-center justify-center rounded-full bg-surface-muted">
          <Icon size={24} color={colors.txSecondary} strokeWidth={2} />
        </View>
      ) : (
        <Image source={BRAND_IMAGES[pose]} {...HIDDEN} resizeMode="contain" style={{ width: MASCOT, height: MASCOT, marginBottom: 6 }} />
      )}
      <AppText variant={compact ? 'bodySemibold' : 'heading'} className="text-center">
        {title}
      </AppText>
      {subtitle ? (
        <AppText variant={compact ? 'caption' : 'body'} color="secondary" className="mt-1 max-w-[320px] text-center">
          {subtitle}
        </AppText>
      ) : null}
      {action ? <View className="mt-4">{action}</View> : null}
    </View>
  )
}
