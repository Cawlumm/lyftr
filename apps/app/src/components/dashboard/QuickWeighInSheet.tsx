import { useEffect, useId, useState } from 'react'
import { Pressable, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Scale, X } from '../ui/icons'
import { useAsyncAction, todayStr, weightError, weightShort, type WeightLog, entryDay, useTranslation } from '@lyftr/shared'
import {
  Alert, AppText, Button, DateInput, Field, KeyboardDoneAccessory,
  RequiredLegend, Sheet,
} from '../ui'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useWeightEntry } from '../../lib/useWeightEntry'
import { UnitQuestion } from '../settings/UnitQuestion'
import { saveWeightLog } from '../../lib/saveLog'
import { useTheme } from '../../theme/useTheme'
import { WeighInField } from '../weight/WeighInField'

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
}

// Mobile port of web QuickWeighInSheet: a bottom-sheet weight logger reused by the
// Dashboard. Same logic as the Weight page's log form (prefill, same-day duplicate
// guard, collapsible date/note, validation) but self-contained in a Sheet.
export function QuickWeighInSheet({ open, lastValue, lastLog, onClose, onSuccess, onQueued }: Props) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const unit = settings.weight_unit
  const wUnit = weightShort(unit)
  const { colors, accent } = useTheme()
  const titleId = useId()

  const known = useUnitKnown()
  const weight = useWeightEntry(unit)
  const value = weight.text
  const setValue = weight.type
  const fillWeight = weight.fill
  const [date, setDate] = useState(todayStr())
  const [notes, setNotes] = useState('')
  const [showExtras, setShowExtras] = useState(false)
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

  return (
    <Sheet open={open} onClose={onClose} haptic="selection" labelledBy={titleId}>
      {known ? (
      <View className="px-5 pb-2">
        {/* Header */}
        <View className="mb-4 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <View className="h-8 w-8 items-center justify-center rounded-lg border border-brand-500/20 bg-brand-500/10">
              <Scale size={16} color={accent} />
            </View>
            <AppText nativeID={titleId} variant="heading">{t('home.quickWeighIn.title')}</AppText>
          </View>
          <Pressable onPress={onClose} hitSlop={8} className="p-1.5 active:opacity-60" accessibilityLabel={t('common.close')}>
            <X size={20} color={colors.txMuted} />
          </Pressable>
        </View>

        <View className="gap-4">
          <RequiredLegend />
          {(error || save.error) ? (
            <Alert variant="error" size="compact">{error || save.error}</Alert>
          ) : null}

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

          <WeighInField value={value} onChange={setValue} accessibilityLabel={t('home.quickWeighIn.weight')} />

          {!showExtras ? (
            <Pressable onPress={() => setShowExtras(true)} hitSlop={6} className="self-start active:opacity-60">
              <AppText variant="caption" color="brand">{t('home.quickWeighIn.changeDateOrNote')}</AppText>
            </Pressable>
          ) : (
            <View className="gap-3">
              <DateInput label={t('home.quickWeighIn.date')} value={date} onChange={setDate} maximumDate={new Date()} />
              <Field
                label={t('home.quickWeighIn.note')}
                value={notes}
                onChangeText={setNotes}
                placeholder={t('weight.notePlaceholder')}
                maxLength={200}
              />
            </View>
          )}

          <Button
            title={save.busy ? t('common.saving') : t('common.save')}
            onPress={() => submit()}
            loading={save.busy}
            disabled={!(parseFloat(value) > 0) || save.busy}
          />
        </View>
      </View>
      ) : <UnitQuestion titleId={titleId} />}
      <KeyboardDoneAccessory />
    </Sheet>
  )
}
