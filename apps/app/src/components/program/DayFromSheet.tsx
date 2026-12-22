import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { apiErrorMessage, dayLabel, useTranslation, type ProgramDay } from '@lyftr/shared'
import { Alert, AppText, Sheet, SheetHead, interactive } from '../ui'
import { client } from '../../lib/lyftr'
import type { OtherProgram } from './dayCopy'

/** The days of the other programs, to copy one. */
export function DayFromSheet({ open, program, onClose, onPick }: {
  open: boolean
  /** The one being added to, left out. */
  program: number
  onClose: () => void
  onPick: (day: ProgramDay) => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const { height } = useWindowDimensions()
  const [programs, setPrograms] = useState<OtherProgram[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    client.programAPI.list({ limit: 100 }).then(
      (rows) => setPrograms((rows ?? []).filter((p) => p.id !== program)),
      (cause) => setError(apiErrorMessage(cause, t('programs.page.programsFailed'))),
    )
  }, [open, program, t])

  const days = (programs ?? []).flatMap((p) => (p.days ?? []).map((d, i) => ({ p, d, i })).filter(({ d }) => !d.is_rest_day && (d.exercises ?? []).length))

  return (
    <Sheet open={open} onClose={onClose} labelledBy={titleId} width="sm">
      <SheetHead title={t('programs.page.fromOther')} titleId={titleId} onClose={onClose} />
      <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerClassName="px-[22px]">
        {error ? <Alert variant="error" size="compact" className="mb-3">{error}</Alert> : null}
        {programs && !days.length ? <AppText variant="body" color="secondary">{t('programs.page.noOther')}</AppText> : null}
        <View>
          {days.map(({ p, d, i }) => (
            <Pressable
              key={`${p.id}:${d.id}`}
              accessibilityRole="button"
              onPress={() => { onPick(d); onClose() }}
              className={`min-h-14 justify-center py-2 active:opacity-60 ${interactive('hover:opacity-70', { inset: true })}`}
            >
              <AppText variant="bodySemibold">{dayLabel(d, i)}</AppText>
              <AppText variant="caption">{p.name}</AppText>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  )
}
