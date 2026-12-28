import { addDays, upcomingDayLabel, useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { PickSheet } from '../program/PickSheet'

/** The next workout's day: one of the seven from `from` on. */
export function PickDaySheet({ open, from, onPick, onClose }: { open: boolean; from: string; onPick: (day: string) => void; onClose: () => void }) {
  const { t } = useTranslation()
  // Weekdays are written small in Spanish; here each starts its own line.
  const line = (day: string) => { const words = upcomingDayLabel(day); return words.charAt(0).toLocaleUpperCase() + words.slice(1) }
  const days = async () => Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({
    key: day, title: line(day), onPress: () => { haptic.select(); onPick(day) },
  }))
  return <PickSheet open={open} title={t('home.pickDay.title')} load={days} empty="" failed="" onClose={onClose} />
}
