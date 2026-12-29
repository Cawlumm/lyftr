import { useEffect, useId, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { useAsyncAction, dayToInstant, displayWeight, entryDay, formatDay, formatNumber, resolveWeightLbs, semanticInk, useTranslation, weightError, weightShort, type WeightLog } from '@lyftr/shared'
import { Alert, DateInput, Field, Sheet, SheetHead } from '../ui'
import { Icon } from '../ui/Icon'
import { Trash2 } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../ui/Pad'
import { SheetPill } from '../ui/SheetPill'
import { UnitQuestion } from '../settings/UnitQuestion'
import { useSettingsStore, client } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useWeightEntry } from '../../lib/useWeightEntry'
import { dropWaiting, weighInDay, weighInOn } from '../../lib/weighIn'
import { useTheme } from '../../theme/useTheme'
import { SCALE_LOW } from './scaleArt'
import { WeighInAgain } from './WeighInAgain'

// One weigh-in, to change or remove. It is saved as it closes; a save that fails keeps it open and
// says why.
export function WeighInEditSheet({ log, recent, onClose, onSaved, onRemoved }: {
  /** Null while closed. */
  log: WeightLog | null
  recent: readonly number[]
  onClose: () => void
  onSaved: () => void
  onRemoved: (log: WeightLog) => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const known = useUnitKnown()
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const weight = useWeightEntry(unit)
  const { fill } = weight
  const [date, setDate] = useState('')
  const [notes, setNotes] = useState('')
  const [extras, setExtras] = useState({ date: false, note: false })
  const pad = usePad(['weight'])
  const typing = useFoot(pad).away
  const [rejected, setRejected] = useState<number | null>(null)
  // The weigh-in the new day already holds, while it is being asked about.
  const [taken, setTaken] = useState<WeightLog | null>(null)
  const save = useAsyncAction(async (entry: WeightLog, confirmed?: boolean) => {
    const moved = date !== entryDay(entry)
    // No answer throws, and nothing is moved: the other one would be gone unasked.
    if (moved && !confirmed) {
      const first = await weighInOn(date, { except: entry.id })
      if (first) { setTaken(first); return }
    }
    await client.weightAPI.update(entry.id, {
      weight: resolveWeightLbs(weight.text, entry.weight, unit),
      notes: notes.trim(),
      logged_at: dayToInstant(date, entry.logged_at),
    })
    if (moved) await dropWaiting(date)
    onSaved()
    onClose()
  }, t('common.saveFailed'))
  const remove = useAsyncAction(async (entry: WeightLog) => {
    await client.weightAPI.delete(entry.id)
    onRemoved(entry)
    onClose()
  }, t('weight.deleteFailed'))

  useEffect(() => {
    if (!log) return
    fill(log.weight)
    setDate(entryDay(log))
    setNotes(log.notes ?? '')
    setExtras({ date: false, note: false })
    pad.close()
    setRejected(null)
    setTaken(null)
    save.reset()
    remove.reset()
    // One start for each entry opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log?.id])

  const done = () => {
    if (!log || save.busy || remove.busy) return
    // Closing over the question is "Keep the first one": saving again would only ask it again.
    if (taken) { onClose(); return }
    const changed = resolveWeightLbs(weight.text, log.weight, unit) !== log.weight || date !== entryDay(log) || notes.trim() !== (log.notes ?? '')
    // A second press after a refusal leaves it as it was.
    if (!known || !changed || save.error || rejected !== null) { onClose(); return }
    const w = parseFloat(weight.text)
    if (weightError(w, unit)) { setRejected(w); return }
    void save.run(log)
  }

  const rule = numberRule('bodyweight', { unit, recent })
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  const error = rejected === null ? save.error || remove.error : weightError(rejected, unit)
  return (
    <Sheet open={!!log} onClose={taken ? done : orAway(pad, done)} haptic="selection" labelledBy={titleId}>
      {!known ? <UnitQuestion titleId={titleId} /> : log && taken ? (
        <WeighInAgain
          titleId={titleId}
          first={taken}
          unit={unit}
          busy={save.busy}
          error={save.error}
          onReplace={() => { void save.run(log, true) }}
          onKeep={onClose}
        />
      ) : log ? (
        <>
          <SheetHead
            title={weighInDay(entryDay(log))}
            titleId={titleId}
            onClose={typing ? undefined : done}
            closeLabel={t('common.done')}
          />
          <PadScroll pad={pad} style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <NumberLine
              rule={rule}
              value={weight.text}
              onChange={(next) => { setRejected(null); save.reset(); weight.type(next) }}
              name={t('common.weightName')}
              unit={weightShort(unit)}
              pad={pad}
              id="weight"
              size={40}
              window={SCALE_LOW}
            />
            <View className="gap-3 px-[22px] pt-3">
              {error ? <Alert variant="error" size="compact">{error}</Alert> : null}
              {typing ? null : (
                <>
                  <View className="flex-row flex-wrap items-center gap-2">
                    {extras.date ? null : <SheetPill label={formatDay(date || entryDay(log), 'monthDayLong')} onPress={() => setExtras((e) => ({ ...e, date: true }))} />}
                    {extras.note ? null : <SheetPill label={notes ? t('common.notes') : t('weight.page.addNote')} onPress={() => setExtras((e) => ({ ...e, note: true }))} />}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('weight.page.remove', { weight: formatNumber(displayWeight(log.weight, unit), { fixed: true }), unit: weightShort(unit) })}
                      disabled={remove.busy}
                      onPress={() => { void remove.run(log) }}
                      className={`ml-auto h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70', { disabled: remove.busy })}`}
                    >
                      <Icon icon={Trash2} size="lg" color={danger} />
                    </Pressable>
                  </View>
                  {extras.date ? <DateInput label={t('home.quickWeighIn.date')} value={date} onChange={(d) => { save.reset(); setDate(d) }} maximumDate={new Date()} /> : null}
                  {extras.note ? (
                    <Field label={t('home.quickWeighIn.note')} value={notes} onChangeText={(n) => { save.reset(); setNotes(n) }} placeholder={t('weight.notePlaceholder')} maxLength={200} />
                  ) : null}
                </>
              )}
            </View>
          </PadScroll>
          <PadFoot pad={pad} title={t('common.save')} onPress={done} onlyTyping />
        </>
      ) : null}
    </Sheet>
  )
}
