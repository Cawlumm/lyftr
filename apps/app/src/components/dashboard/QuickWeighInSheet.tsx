import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useAsyncAction, todayStr, weightError, weightShort, type WeightLog, entryDay, formatDay, formatNumber, displayWeight, useTranslation } from '@lyftr/shared'
import { Alert, AppText, Button, DateInput, Field, KeyboardDoneAccessory, Sheet, SheetHead } from '../ui'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { SHEET_SOFT } from '../ui/sheetColors'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useWeightEntry } from '../../lib/useWeightEntry'
import { UnitQuestion } from '../settings/UnitQuestion'
import { saveWeightLog } from '../../lib/saveLog'
import { useTheme } from '../../theme/useTheme'

interface Props {
  open: boolean
  /** Latest weight in the display unit, prefilled into the field (null = empty). */
  lastValue: number | null
  /** Latest log — powers the "already logged today" guard. */
  lastLog?: WeightLog | null
  onClose: () => void
  onSuccess: (log: WeightLog) => void
  /** The server gave no answer in time: the weigh-in is on this phone and uploads itself. */
  onQueued: () => void
  onHeight?: (height: number) => void
}

// The quick weigh-in: the last weight on the number line, nudge and save. Day and note wait
// behind their buttons; a second weigh-in of a day is asked about first.
export function QuickWeighInSheet({ open, lastValue, lastLog, onClose, onSuccess, onQueued, onHeight }: Props) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const unit = settings.weight_unit
  const wUnit = weightShort(unit)
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const titleId = useId()

  const known = useUnitKnown()
  const weight = useWeightEntry(unit)
  const value = weight.text
  const setValue = weight.type
  const fillWeight = weight.fill
  const [date, setDate] = useState(todayStr())
  const [notes, setNotes] = useState('')
  const [showExtras, setShowExtras] = useState(false)
  const [typing, setTyping] = useState(false)
  // The rejected weight, not the sentence about it: the text is made at render from the current
  // unit and language, so a banner already on screen follows a switch of either.
  const [rejected, setRejected] = useState<number | null>(null)
  const [showDuplicateWarning, setShowDuplicateWarning] = useState(false)
  const [dupDismissed, setDupDismissed] = useState(false)

  // Reset every time the sheet opens (mirrors web's isOpen effect).
  useEffect(() => {
    if (!open) return
    // From the stored weight where there is one: the number shown changes with the unit.
    if (lastLog) fillWeight(lastLog.weight)
    else setValue(lastValue && lastValue > 0 ? String(lastValue) : '')
    setDate(todayStr())
    setNotes('')
    setShowExtras(false)
    setTyping(false)
    setRejected(null)
    setShowDuplicateWarning(false)
    setDupDismissed(false)
    // Not on a change of unit: that converts what is in the box (useWeightEntry), and must not
    // put the last weigh-in back over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lastLog?.weight])

  const save = useAsyncAction(async () => {
    // Through the outbox: no answer in 4 s keeps it on the phone, uploads it later.
    const saved = await saveWeightLog({ weight: weight.toLbs(), notes, day: date })
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    if (saved.status === 'saved') onSuccess(saved.sent.result)
    else onQueued()
    onClose()
  }, t('common.saveFailed'))

  const error = rejected === null ? '' : weightError(rejected, unit) ?? ''

  const submit = async (forceDismissed = false) => {
    if (save.busy) return
    setTyping(false)
    const w = parseFloat(value)
    const wErr = weightError(w, unit)
    if (wErr) {
      setRejected(w)
      return
    }
    if (!(forceDismissed || dupDismissed) && lastLog && entryDay(lastLog) === date) {
      setShowDuplicateWarning(true)
      return
    }
    setRejected(null)
    setShowDuplicateWarning(false)
    void save.run()
  }

  const rule = numberRule('bodyweight', { unit })
  // Either one opens both, so a day and a note are one press apart from each other, not two.
  const pill = (label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: showExtras }}
      onPress={() => setShowExtras(true)}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
      className="min-h-11 justify-center rounded-full px-4 active:opacity-60"
    >
      <AppText variant="bodySemibold">{label}</AppText>
    </Pressable>
  )

  return (
    <Sheet open={open} onClose={onClose} haptic="selection" labelledBy={titleId} onHeight={onHeight}>
      {known ? (
        <>
          <SheetHead
            title={typing ? t('home.quickWeighIn.weight') : t('home.quickWeighIn.title')}
            sub={typing ? t('home.quickWeighIn.title') : lastLog
              ? t('numberLine.last', { weight: formatNumber(displayWeight(lastLog.weight, unit)), unit: wUnit, date: formatDay(entryDay(lastLog), 'monthDayYear') })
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
            />
            <View className="gap-3 px-[22px] pt-3">
              {error || save.error ? <Alert variant="error" size="compact">{error || save.error}</Alert> : null}

              {showDuplicateWarning && lastLog ? (
                <Alert
                  variant="warning"
                  actions={[
                    { label: t('common.cancel'), onPress: () => setShowDuplicateWarning(false) },
                    {
                      label: t('weight.logAnyway'),
                      primary: true,
                      onPress: () => { setDupDismissed(true); setShowDuplicateWarning(false); submit(true) },
                    },
                  ]}
                >
                  {t('home.quickWeighIn.duplicateToday', { weight: lastValue, unit: wUnit })}
                </Alert>
              ) : null}

              {typing ? null : (
                <>
                  {showExtras ? (
                    <>
                      <DateInput label={t('home.quickWeighIn.date')} value={date} onChange={setDate} maximumDate={new Date()} />
                      <Field
                        label={t('home.quickWeighIn.note')}
                        value={notes}
                        onChangeText={setNotes}
                        placeholder={t('weight.notePlaceholder')}
                        maxLength={200}
                      />
                    </>
                  ) : (
                    <View className="flex-row flex-wrap justify-center gap-2">
                      {pill(date === todayStr() ? t('common.day.today') : formatDay(date, 'monthDayYear'))}
                      {pill(t('common.notes'))}
                    </View>
                  )}
                </>
              )}

              <Button
                size="pill"
                title={save.busy ? t('common.saving') : t('common.save')}
                onPress={() => submit()}
                loading={save.busy}
                disabled={!(parseFloat(value) > 0) || save.busy}
              />
            </View>
          </ScrollView>
        </>
      ) : <UnitQuestion titleId={titleId} />}
      <KeyboardDoneAccessory />
    </Sheet>
  )
}
