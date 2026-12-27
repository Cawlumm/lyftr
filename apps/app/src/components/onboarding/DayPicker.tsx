import { Pressable, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { usePickInk } from '../ui/choice'
import { PRESS, interactive, webToggle } from '../ui/interaction'
import { CHOICE } from '../ui/objects/hues'
import { AppText } from '../ui/Typography'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'
import { DAYS_OPTIONS, type Days } from './options'
import { useCompact } from './stage'

// Days a week as five equal buttons. A pick only changes colour, so nothing in the row moves.
export function DayPicker({ label, value, onChange }: { label: string; value: Days | null; onChange: (days: Days) => void }) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const { sel, selInk } = usePickInk()
  const compact = useCompact()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-2">
      {DAYS_OPTIONS.map((d) => {
        const on = value === d
        const press = () => {
          if (!on) haptic.select()
          onChange(d)
        }
        return (
          <Pressable
            key={d}
            testID={`days-${d}`}
            accessibilityRole="radio"
            accessibilityLabel={t('onboarding.training.days.option', { count: d })}
            accessibilityState={{ checked: on, selected: on }}
            onPress={press}
            {...webToggle(on, press)}
            className={`flex-1 items-center justify-center ${PRESS.control} ${interactive('')}`}
            style={{ minHeight: compact ? 56 : 72, borderRadius: compact ? 18 : 20, borderWidth: 1, borderColor: on ? sel : CHOICE[isDark ? 'dark' : 'light'].edge, backgroundColor: on ? sel : colors.raised }}
          >
            <AppText variant="numeric" className={`${compact ? 'text-[24px] leading-[28px]' : 'text-[28px] leading-[32px]'}`} style={{ color: on ? selInk : colors.txPrimary }}>{d}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
