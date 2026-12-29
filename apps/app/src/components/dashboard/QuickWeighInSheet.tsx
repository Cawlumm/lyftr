import { useEffect, useId, useState } from 'react'
import { View, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import { todayStr, weightError, weightShort, type WeightLog, entryDay, formatDate, formatNumber, displayWeight, relativeDayLabel, useTranslation } from '@lyftr/shared'
import { Alert, DateInput, Field, Sheet, SheetHead } from '../ui'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { orAway, PadFoot, PadScroll, useFoot, usePad } from '../ui/Pad'
import { SheetPill } from '../ui/SheetPill'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useWeightEntry } from '../../lib/useWeightEntry'
import { UnitQuestion } from '../settings/UnitQuestion'
import { useWeighInSave } from '../../lib/useWeighInSave'
import { SCALE_LOW } from '../weight/scaleArt'
import { WeighInAgain } from '../weight/WeighInAgain'

interface Props {
  open: boolean
  /** Latest weight in the display unit, prefilled into the field (null = empty). */
  lastValue: number | null
  /** Latest log — powers the "already logged today" question. */
  lastLog?: WeightLog | null
  /** The last weigh-ins in pounds, newest first: they set what one press adds. */
  recent?: readonly number[]
  /** Opens on the keys: the person pressed the number itself. */
  startTyping?: boolean
  onClose: () => void
  onSuccess: (log: WeightLog) => void
  /** The server gave no answer in time: the weigh-in is on this phone and uploads itself. */
  onQueued: () => void
  onHeight?: (height: number) => void
}

// The quick weigh-in: the last weight in the scale's window, nudge and save. Day and note wait
// behind their own buttons; a second weigh-in of a day is asked about before it is saved.
export function QuickWeighInSheet({ open, lastValue, lastLog, recent, startTyping = false, onClose, onSuccess, onQueued, onHeight }: Props) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const unit = settings.weight_unit
  const wUnit = weightShort(unit)
  const { height } = useWindowDimensions()
  const titleId = useId()

  const known = useUnitKnown()
  const weight = useWeightEntry(unit)
  const value = weight.text
  const setValue = weight.type
  const fillWeight = weight.fill
  const offerWeight = weight.offer
  const [date, setDate] = useState(todayStr())
  const [notes, setNotes] = useState('')
  const [extras, setExtras] = useState({ date: false, note: false })
  const pad = usePad(['weight'])
  const typing = useFoot(pad).away
  // The rejected weight, not the sentence about it: the text is made at render from the current
  // unit and language, so a banner already on screen follows a switch of either.
  const [rejected, setRejected] = useState<number | null>(null)
  const save = useWeighInSave({
    onDone: (log) => {
      if (log) onSuccess(log)
      else onQueued()
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      onClose()
    },
    failed: t('common.saveFailed'),
  })

  // Reset every time the sheet opens.
  useEffect(() => {
    if (!open) return
    // From the stored weight where there is one: the number shown changes with the unit.
    if (lastLog) fillWeight(lastLog.weight)
    else weight.clear(lastValue && lastValue > 0 ? String(lastValue) : '')
    setDate(todayStr())
    setNotes('')
    setExtras({ date: false, note: false })
    // Nothing to start from: the keys are up and the window is empty.
    const first = !lastLog && !(lastValue && lastValue > 0)
    pad.close()
    if (startTyping || first) pad.open('weight')
    setRejected(null)
    save.reset()
    // Not on a change of unit: that converts what is in the box (useWeightEntry), and must not
    // put the last weigh-in back over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  // A last weigh-in that comes while the sheet is open fills the box, never over a typed number.
  useEffect(() => {
    if (open && lastLog) offerWeight(lastLog.weight)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastLog?.weight])

  const rule = numberRule('bodyweight', { unit, recent })
  const error = rejected === null ? '' : weightError(rejected, unit) ?? ''

  const submit = () => {
    if (save.busy) return
    const w = parseFloat(value)
    if (weightError(w, unit)) {
      setRejected(w)
      return
    }
    setRejected(null)
    void save.add({ day: date, lbs: weight.toLbs(), notes }, lastLog)
  }
  // Not while the day is being looked at: a closed sheet could not ask, and the weight would be lost.
  const close = () => { if (!save.busy) onClose() }

  return (
    <Sheet open={open} onClose={orAway(pad, close)} haptic="selection" labelledBy={titleId} onHeight={onHeight}>
      {!known ? <UnitQuestion titleId={titleId} /> : save.question ? (
        <WeighInAgain
          titleId={titleId}
          first={save.question.first}
          unit={unit}
          busy={save.busy}
          error={save.error}
          onReplace={save.confirm}
          // Keeping the first ends it; with no first to keep, back to what was typed.
          onKeep={save.question.first ? onClose : save.cancel}
        />
      ) : (
        <>
          <SheetHead
            title={t('home.quickWeighIn.title')}
            sub={lastLog
              ? t('weight.page.last', { day: relativeDayLabel(entryDay(lastLog)), weight: formatNumber(displayWeight(lastLog.weight, unit), { fixed: true }) })
              : t('weight.page.first')}
            titleId={titleId}
            onClose={close}
          />
          <PadScroll pad={pad} style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <NumberLine
              rule={rule}
              value={value}
              onChange={setValue}
              name={t('common.weightName')}
              unit={wUnit}
              pad={pad}
              id="weight"
              size={40}
              window={SCALE_LOW}
            />
            <View className="gap-3 px-[22px] pt-3">
              {error || save.error ? <Alert variant="error" size="compact">{error || save.error}</Alert> : null}
              {typing ? null : (
                <>
                  <View className="flex-row flex-wrap justify-center gap-2">
                    {extras.date ? null : (
                      <SheetPill
                        label={date === todayStr() ? t('weight.page.now', { time: formatDate(new Date(), 'time') }) : relativeDayLabel(date)}
                        onPress={() => setExtras((e) => ({ ...e, date: true }))}
                      />
                    )}
                    {extras.note ? null : <SheetPill label={t('weight.page.addNote')} onPress={() => setExtras((e) => ({ ...e, note: true }))} />}
                  </View>
                  {extras.date ? <DateInput label={t('home.quickWeighIn.date')} value={date} onChange={setDate} maximumDate={new Date()} /> : null}
                  {extras.note ? (
                    <Field label={t('home.quickWeighIn.note')} value={notes} onChangeText={setNotes} placeholder={t('weight.notePlaceholder')} maxLength={200} />
                  ) : null}
                </>
              )}
            </View>
          </PadScroll>
          <PadFoot
            pad={pad}
            title={save.busy ? t('common.saving') : t('common.save')}
            onPress={submit}
            loading={save.busy}
            disabled={!(parseFloat(value) > 0) || save.busy}
          />
        </>
      )}
    </Sheet>
  )
}
