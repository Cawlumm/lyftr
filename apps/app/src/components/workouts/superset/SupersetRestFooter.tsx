import { View } from 'react-native'
import { shortExerciseName, useTranslation } from '@lyftr/shared'
import { AppText } from '../../ui'
import { Icon } from '../../ui/Icon'
import { Timer } from '../../ui/icons'
import { useGroupColors } from './colors'

export interface SupersetRestFooterProps {
  /** Already formatted, e.g. restLabel(75) or "1:15". */
  rest: string
  /** The member the round ends on (its rest is the one used, as roundRest says). */
  afterName: string
  /** 1-based number of the round that follows. Omit (or null) for the last round. */
  nextRound?: number | null
  colorIndex: number
}

// A timer chip with the duration at the block's foot. The sentence ("Rest 1:15 after Row, then
// round 3") is the label screen readers hear and the web tooltip; sighted users get the icon
// and the number, since the header already says rest comes after each round.
export function SupersetRestFooter({ rest, afterName, nextRound, colorIndex }: SupersetRestFooterProps) {
  const { t } = useTranslation()
  const c = useGroupColors(colorIndex)
  const label = nextRound
    ? t('workouts.superset.restThen', { rest, name: shortExerciseName(afterName), n: nextRound })
    : t('workouts.superset.restThenLast', { rest, name: shortExerciseName(afterName) })
  return (
    <View className="flex-row items-center justify-end border-t border-surface-border bg-surface-base px-3.5 py-2">
      <View
        role="img"
        aria-label={label}
        accessibilityLabel={label}
        // @ts-expect-error title is a react-native-web prop (tooltip); native ignores it
        title={label}
        className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
        style={{ backgroundColor: c.tint }}
      >
        <Icon icon={Timer} size={15} color={c.ink} />
        <AppText variant="bodySemibold" className="text-[13px]" style={{ color: c.ink }}>{rest}</AppText>
      </View>
    </View>
  )
}
