import { useState } from 'react'
import { Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { dayColours, dayLabel, formatDay, useTranslation, type EditableProgram, type ProgramRounds } from '@lyftr/shared'
import { AppText, interactive } from '../ui'
import { Moon } from '../ui/icons'
import { TextLink } from '../train/TextLink'
import { EmptyPlace } from '../train/EmptyPlace'
import { DISCS } from '../progress/liftArt'
import { useTheme } from '../../theme/useTheme'

const DATE = 56
const COLUMN = 42
const WIDEST = 76
const ROWS = 6
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

/** Every round of the program: a column a day, a row a round, newest on top. A column's name picks its day. */
export function Wall({ program, rounds, picked, onPick }: {
  program: EditableProgram
  /** The server's rounds, newest first; empty when it does not say. */
  rounds: ProgramRounds['rounds']
  picked: string | undefined
  onPick: (key: string) => void
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [all, setAll] = useState(false)
  const [width, setWidth] = useState(0)
  const days = program.days
  const names = days.map((d, i) => (d.is_rest_day && !d.name ? t('programs.page.restShort') : dayLabel(d, i)))
  // The dates grow with the text size, and their column with them.
  const dates = DATE * Math.min(useWindowDimensions().fontScale || 1, 1.5)
  const colourOf = dayColours(names.filter((_, i) => !days[i].is_rest_day))
  const done = new Set(program.done_day_ids ?? [])
  const next = days[program.current_day_index]?.key
  const now = rounds.find((r) => r.current)
  const past = rounds.filter((r) => !r.current)
  const shown = all ? past : past.slice(0, ROWS - 1)
  // More days than fit beside the date scroll sideways together.
  const wide = width > 0 && dates + days.length * COLUMN > width
  // A program of one or two days is not spread over the page.
  const column = wide || !width ? COLUMN : Math.min(WIDEST, (width - dates) / Math.max(1, days.length))
  const disc = Math.min(46, column - 6)
  const date = (day: string | undefined) => (day ? formatDay(day, 'monthDay') : '')
  const began = now?.began ?? now?.workouts[0]?.day

  const row = (key: string, label: string, spoken: string, cell: (i: number) => React.ReactNode, current?: boolean) => (
    <View key={key} accessible accessibilityRole="summary" accessibilityLabel={spoken} role="group" aria-label={spoken} className="flex-row items-center" style={{ minHeight: current ? 54 : 46 }}>
      <View {...HIDDEN} style={{ width: dates }}>
        <AppText variant="caption" numberOfLines={1} color={current ? 'primary' : 'secondary'} className={current ? 'font-sans-heavy' : ''}>{label}</AppText>
      </View>
      {days.map((d, i) => (
        // Its name above is the button that is read out; this only takes the same press.
        <Pressable key={d.key} {...HIDDEN} accessible={false} tabIndex={-1} testID={`${key}:${i}`} onPress={() => onPick(d.key)} style={{ width: column }} className={`items-center justify-center self-stretch ${d.key === picked ? 'bg-surface-muted' : ''}`}>
          {cell(i)}
        </Pressable>
      ))}
    </View>
  )
  const plate = (colour: number) => <Image source={DISCS[colour]} style={{ width: disc, height: disc }} />

  const trainedNow = names.filter((_, i) => days[i].id != null && done.has(days[i].id!)).join(', ')
  const nowKey = 'now'
  const spokenNow = trainedNow ? t('programs.page.roundOf', { date: date(began), days: trainedNow }) : t('programs.page.roundOfNone', { date: date(began) })
  const cellNow = (i: number) => {
    const d = days[i]
    if (d.is_rest_day) return <Moon size={16} color={colors.txSecondary} />
    if (d.id != null && done.has(d.id)) return plate(colourOf(names[i]))
    return <EmptyPlace size={disc} next={d.key === next} />
  }
  const current = row(nowKey, date(began), spokenNow, cellNow, true)

  const grid = (
    <View>
      <View className="flex-row" style={{ paddingLeft: dates }} role="group">
        {days.map((d, i) => {
          const on = d.key === picked
          const how = d.is_rest_day ? t('programs.page.dayFree') : d.id != null && done.has(d.id) ? t('programs.page.dayDone') : d.key === next ? t('programs.page.dayNext') : t('programs.page.dayLater')
          return (
            <Pressable
              key={d.key}
              onPress={() => onPick(d.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              aria-pressed={on}
              accessibilityLabel={`${names[i]}, ${how}`}
              style={{ width: column }}
              className={`min-h-11 items-center justify-center rounded-t-2xl px-0.5 active:opacity-70 ${on ? 'bg-surface-muted' : ''} ${interactive('hover:opacity-80', { inset: true })}`}
            >
              <AppText variant="caption" color={on ? 'primary' : 'secondary'} numberOfLines={2} className={`text-center text-[12.5px] leading-[15px] ${on ? 'font-sans-heavy' : ''}`}>{names[i]}</AppText>
            </Pressable>
          )
        })}
      </View>
      {current}
      {shown.map((r, k) => {
        const trained = new Set(r.workouts.flatMap((w) => w.covered_day_ids ?? [w.program_day_id]))
        const day = r.began
        const list = names.filter((_, i) => trained.has(days[i].id!)).join(', ')
        return row(`${day}:${k}`, date(day), list ? t('programs.page.roundOf', { date: date(day), days: list }) : t('programs.page.roundOfNone', { date: date(day) }),
          (i) => (days[i].id != null && trained.has(days[i].id!) ? plate(colourOf(names[i])) : null))
      })}
    </View>
  )

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} className="mt-2" role="group" aria-label={t('programs.page.wall')}>
      {wide ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{grid}</ScrollView> : grid}
      {past.length > shown.length ? <TextLink title={t('programs.page.earlier')} onPress={() => setAll(true)} /> : null}
    </View>
  )
}
