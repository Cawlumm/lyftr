import { Image, Pressable, ScrollView, View } from 'react-native'
import { dayColours, dayLabel, useTranslation, type Program, type ProgramDay } from '@lyftr/shared'
import { AppText, interactive } from '../ui'
import { Moon } from '../ui/icons'
import { DISCS } from '../progress/liftArt'
import { EmptyPlace } from './EmptyPlace'
import { useTheme } from '../../theme/useTheme'

const DISC = 46
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

// The program's round: a disc in its day's colour for each day done, an empty place for each still to
// come. A tap shows that day, to be started instead.
export function Round({ program, picked, next, onPick }: {
  program: Program
  picked: number | undefined
  next: number | undefined
  onPick: (day: ProgramDay) => void
}) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const days = program.days ?? []
  const colourOf = dayColours(days.filter((d) => !d.is_rest_day).map((d, i) => dayLabel(d, i)))
  const done = new Set(program.done_day_ids ?? [])
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }} role="group" aria-label={t('train.round')}>
      {days.map((day, i) => {
        const name = dayLabel(day, i)
        const trained = day.id != null && done.has(day.id)
        const on = day.id === picked
        const startable = !day.is_rest_day && (day.exercises ?? []).length > 0
        const how = day.is_rest_day ? t('train.free') : trained ? t('train.roundDone') : day.id === next ? t('train.roundNext') : t('train.roundLater')
        return (
          <Pressable
            key={day.id ?? i}
            onPress={() => onPick(day)}
            disabled={!startable}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled: !startable }}
            aria-pressed={on}
            accessibilityLabel={`${name}, ${how}`}
            className={`min-h-[76px] min-w-[52px] flex-1 items-center justify-end gap-1 px-0.5 active:opacity-70 ${interactive('hover:opacity-85')}`}
          >
            <View {...HIDDEN} style={{ width: DISC + 6, height: DISC + 6, alignItems: 'center', justifyContent: 'center', borderRadius: DISC, borderWidth: 2, borderColor: on && (trained || day.is_rest_day) ? accent : 'transparent' }}>
              {day.is_rest_day ? <Moon size={18} color={colors.txSecondary} />
                : trained ? <Image source={DISCS[colourOf(name)]} style={{ width: DISC, height: DISC }} />
                  : <EmptyPlace size={DISC} next={day.id === next} picked={on} />}
            </View>
            <AppText variant="caption" color={on ? 'primary' : 'secondary'} numberOfLines={1} className={`text-[12.5px] ${on ? 'font-sans-heavy' : ''}`}>{name}</AppText>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
