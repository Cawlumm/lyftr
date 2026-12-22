import { useEffect, useId, useState } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useAsyncAction, todayStr, weightError, weightShort, type WeightLog, entryDay, formatDate, formatNumber, displayWeight, relativeDayLabel, useTranslation } from '@lyftr/shared'
import { Alert, Button, DateInput, Field, KeyboardDoneAccessory, Sheet, SheetHead } from '../ui'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { SheetPill } from '../ui/SheetPill'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useWeightEntry } from '../../lib/useWeightEntry'
import { UnitQuestion } from '../settings/UnitQuestion'
import { saveWeightLog } from '../../lib/saveLog'
import { replaceWeighIn } from '../../lib/weighIn'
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
  const [date, setDate] = useState(todayStr())
  const [notes, setNotes] = useState('')
  const [extras, setExtras] = useState({ date: false, note: false })
  const [typing, setTyping] = useState(false)
  // The rejected weight, not the sentence about it: the text is made at render from the current
  // unit and language, so a banner already on screen follows a switch of either.
  const [rejected, setRejected] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)

  // Reset every time the sheet opens.
  useEffect(() => {
    if (!open) return
    // From the stored weight where there is one: the number shown changes with the unit.
    if (lastLog) fillWeight(lastLog.weight)
    else setValue(lastValue && lastValue > 0 ? String(lastValue) : '')
    setDate(todayStr())
    setNotes('')
    setExtras({ date: false, note: false })
    setTyping(startTyping)
    setRejected(null)
    setAsking(false)
    // Not on a change of unit: that converts what is in the box (useWeightEntry), and must not
    // put the last weigh-in back over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lastLog?.weight])

  const done = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    onClose()
  }
  const save = useAsyncAction(async () => {
    // Through the outbox: no answer in 4 s keeps it on the phone, uploads it later.
    const saved = await saveWeightLog({ weight: weight.toLbs(), notes, day: date })
    if (saved.status === 'saved') onSuccess(saved.sent.result)
    else onQueued()
    done()
  }, t('common.saveFailed'))
  const replace = useAsyncAction(async (first: WeightLog) => {
    onSuccess(await replaceWeighIn(first, weight.toLbs(), notes))
    done()
  }, t('common.saveFailed'))

  const rule = numberRule('bodyweight', { unit, recent })
  const error = rejected === null ? '' : weightError(rejected, unit) ?? ''

  const submit = () => {
    if (save.busy) return
    setTyping(false)
    const w = parseFloat(value)
    if (weightError(w, unit)) {
      setRejected(w)
      return
    }
    setRejected(null)
    if (lastLog && entryDay(lastLog) === date) setAsking(true)
    else void save.run()
  }

  return (
    <Sheet open={open} onClose={onClose} haptic="selection" labelledBy={titleId} onHeight={onHeight}>
      {!known ? <UnitQuestion titleId={titleId} /> : asking && lastLog ? (
        <WeighInAgain
          titleId={titleId}
          first={lastLog}
          unit={unit}
          busy={save.busy || replace.busy}
          error={save.error || replace.error}
          // One still waiting is replaced by the next one saved for its day.
          onReplace={() => { void (lastLog.id < 0 ? save.run() : replace.run(lastLog)) }}
          onKeep={onClose}
        />
      ) : (
        <>
          <SheetHead
            title={typing ? t('home.quickWeighIn.weight') : t('home.quickWeighIn.title')}
            sub={typing ? t('home.quickWeighIn.title') : lastLog
              ? t('weight.page.last', { day: relativeDayLabel(entryDay(lastLog)), weight: formatNumber(displayWeight(lastLog.weight, unit), { fixed: true }) })
              : undefined}
            titleId={titleId}
            onClose={typing ? () => setTyping(false) : onClose}
            closeLabel={typing ? t('common.done') : undefined}
          />
          <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.75 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <NumberLine
              rule={rule}
              value={value}
              onChange={setValue}
              name={t('common.weightName')}
              unit={wUnit}
              typing={typing}
              onTypingChange={setTyping}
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
              <Button
                size="pill"
                title={save.busy ? t('common.saving') : t('common.save')}
                onPress={submit}
                loading={save.busy}
                disabled={!(parseFloat(value) > 0) || save.busy}
              />
            </View>
          </ScrollView>
        </>
      )}
      <KeyboardDoneAccessory />
    </Sheet>
  )
}
