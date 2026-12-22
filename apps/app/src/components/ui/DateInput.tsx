import { useState, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { CalendarDays } from './icons'
import { dateToDay, formatDate, useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { AppText, Label } from './Typography'
import { Sheet, SheetHead } from './Sheet'

interface Props {
  label?: string
  /** ISO calendar date, YYYY-MM-DD — same value shape as web's <input type=date>. */
  value: string
  onChange: (next: string) => void
  /** Upper bound (e.g. new Date() = today) — mirrors the web input's `max`. */
  maximumDate?: Date
  /** Replaces the default field face; the picker it opens stays. */
  children?: ReactNode
}

// new Date('YYYY-MM-DD') parses as UTC midnight, which *displays* as the previous
// day in negative-offset timezones — so the picker round-trips through local date
// parts. The form's payload keeps web's exact `new Date(date).toISOString()`.
const toLocalDate = (v: string): Date => {
  const [y, m, d] = v.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

// Mirrors web ui/DateInput / <input type=date>: a Field-look row that opens the
// platform date picker.
//
// Android's picker is its own self-dismissing dialog — fine to mount inline.
// iOS's inline calendar, however, needs ~320pt of width; when the DateInput sits
// in a half-width form column, an inline picker mounted in-place gets crushed to
// near-zero and looks like "the picker never opened". So on iOS we present it in a
// sheet, where width is unconstrained.
export function DateInput({ label, value, onChange, maximumDate, children }: Props) {
  const { t } = useTranslation()
  const { colors, accent, isDark } = useTheme()
  const [open, setOpen] = useState(false)
  const date = toLocalDate(value)
  const isIOS = Platform.OS === 'ios'

  // A bound must never exclude the value it is currently showing. The native dialog
  // clamps its initial selection into range, and Android reports that clamped date as
  // a normal 'set' — so a value past the bound gets rewritten to the bound by merely
  // opening the picker and confirming, with the user having chosen nothing.
  //
  // Callers pass `new Date()` ("no future entries"), and an entry *can* sit past the
  // device's today without being in the future: log in UTC+14, fly to UTC-11, and
  // yesterday's entry is dated tomorrow. Silently moving it is the exact day-drift
  // this codebase stores logged_on to prevent.
  const effectiveMax = maximumDate && date > maximumDate ? date : maximumDate

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    // Android fires exactly once (set|dismissed) and the dialog is already gone.
    // On iOS the inline picker stays up (it's in our sheet) — emit on 'set', keep
    // the sheet open so the user can keep scrolling; Done closes it.
    if (event.type === 'set' && selected) onChange(dateToDay(selected))
    if (!isIOS) setOpen(false)
  }

  return (
    <View className="gap-1.5">
      {label ? <Label>{label}</Label> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? t('common.pickDate')}
        onPress={() => setOpen((o) => !o)}
        className={children
          ? 'rounded-xl active:opacity-60'
          : 'h-12 flex-row items-center gap-2.5 rounded-lg border border-surface-border bg-surface-overlay px-3.5 active:scale-[0.99]'}
      >
        {children ?? (
          <>
            <CalendarDays size={16} color={colors.txMuted} />
            <AppText variant="body">{formatDate(date, 'monthDayYear')}</AppText>
          </>
        )}
      </Pressable>

      {/* Android: mount inline — it's a self-contained dialog. */}
      {open && !isIOS && (
        <DateTimePicker
          value={date}
          mode="date"
          display="default"
          maximumDate={effectiveMax}
          onChange={handleChange}
        />
      )}

      {/* iOS: in a sheet, so the inline calendar isn't crushed by the column. The picker is
          mounted only while open: an always-mounted one would spin up its native view on every
          screen load. */}
      {isIOS && open && (
        <Sheet open onClose={() => setOpen(false)} labelledBy="date-sheet">
          <SheetHead title={label ?? t('common.selectDate')} titleId="date-sheet" onClose={() => setOpen(false)} closeLabel={t('common.done')} />
          <View className="px-3">
            <DateTimePicker
              value={date}
              mode="date"
              display="inline"
              maximumDate={effectiveMax}
              onChange={handleChange}
              themeVariant={isDark ? 'dark' : 'light'}
              // Tint the selection to brand so it reads on-theme.
              accentColor={accent}
            />
          </View>
        </Sheet>
      )}
    </View>
  )
}
