import { dayLabel, useTranslation, type ProgramDay } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { PickSheet } from './PickSheet'

/** The days of the other programs, to copy one. */
export function DayFromSheet({ open, program, onClose, onPick }: {
  open: boolean
  /** The one being added to, left out. */
  program: number
  onClose: () => void
  onPick: (day: ProgramDay) => void
}) {
  const { t } = useTranslation()
  const load = async () => {
    const rows = (await client.programAPI.list({ limit: 100 })) ?? []
    return rows.filter((p) => p.id !== program).flatMap((p) => (p.days ?? []).flatMap((d, i) => (d.is_rest_day || !(d.exercises ?? []).length
      ? []
      : [{ key: `${p.id}:${d.id}`, title: dayLabel(d, i), sub: p.name, onPress: () => onPick(d) }])))
  }
  return <PickSheet open={open} title={t('programs.page.fromOther')} load={load} empty={t('programs.page.noOther')} failed={t('programs.page.programsFailed')} onClose={onClose} />
}
