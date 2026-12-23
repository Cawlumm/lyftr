import { useEffect, useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Pencil, Scale, Trash2 } from '../../../src/components/ui/icons'
import { useAsyncAction, uiMessage, isNotFound, dayToInstant, shownWeight, resolveWeightLbs, weightError, weightShort, type WeightLog, entryDay, formatDay, useTranslation, type UiMessage } from '@lyftr/shared'
import { Alert,
  AppText, Button, Card, ConfirmSheet, DateInput, ErrorState, Field, IconButton, Label, Loading, PageHeader,
  Screen, scrollBleed, deleteConfirmProps,
} from '../../../src/components/ui'
import { useWeightEntry } from '../../../src/lib/useWeightEntry'
import { useDisplayUnit, useUnitKnown } from '../../../src/lib/useUnitKnown'
import { UnitAsk } from '../../../src/components/settings/UnitQuestion'
import { client, useSettingsStore } from '../../../src/lib/lyftr'
import { useTheme } from '../../../src/theme/useTheme'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { NumberLine } from '../../../src/components/ui/NumberLine'
import { numberRule } from '../../../src/components/ui/numberLine'
import { PadFoot, usePad, usePadState } from '../../../src/components/ui/Pad'
import { KeyboardAvoid } from '../../../src/components/ui/KeyboardAvoid'

// Web centres the entry in a narrower column than the screen default: a single entry at
// the list's width is a stretched phone card. Native keeps the full width.
const COLUMN = Platform.OS === 'web' ? 'mx-auto w-full max-w-2xl ' : ''

export default function WeightDetail() {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = settings.weight_unit
  const known = useUnitKnown()
  const weight = useWeightEntry(unit)
  const editWeight = weight.text
  const setEditWeight = weight.type
  const fillWeight = weight.fill
  const shown = useDisplayUnit()
  const wUnit = weightShort(shown)
  const { accent } = useTheme()

  const [log, setLog] = useState<WeightLog | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<UiMessage | null>(null)
  const [gone, setGone] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  // Edit mode
  const [editing, setEditing] = useState(false)
  const [editDate, setEditDate] = useState('')
  const [editNotes, setEditNotes] = useState('')
  // The value the box was rejected for, not the sentence, so the banner follows a language switch.
  const [badWeight, setBadWeight] = useState<number | null>(null)

  const pad = usePad(['weight'])
  const weightRule = numberRule('bodyweight', { unit })
  const typing = usePadState(pad, (s) => s.at != null)

  // Delete confirm
  const [confirming, setConfirming] = useState(false)

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/weight'))

  useEffect(() => {
    // A cold load (a bookmark, a reload) is the first screen to run, so nothing has read the
    // unit yet; the edit box is filled once, so it waits for it rather than filling in lbs.
    Promise.all([client.weightAPI.get(Number(id)), fetchSettings()])
      .then(([data]) => {
        setLog(data)
        fillWeight(data.weight)
        setEditDate(entryDay(data))
        setEditNotes(data.notes ?? '')
        // Deep-link from the list kebab's Edit action opens straight into edit mode.
        if (edit) setEditing(true)
      })
      .catch((err) => {
        setGone(isNotFound(err))
        setError({ key: 'errors.unknown', cause: err })
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retryKey])

  const startEdit = () => {
    if (!log) return
    fillWeight(log.weight)
    setEditDate(entryDay(log))
    setEditNotes(log.notes ?? '')
    setBadWeight(null)
    setEditing(true)
  }

  const saveEdit = useAsyncAction(async (entry: WeightLog) => {
    const updated = await client.weightAPI.update(entry.id, {
      // resolveWeightLbs keeps the original lbs when the shown 0.1 value is unchanged
      // (avoids kg round-trip drift); only converts when the user actually edited it.
      weight: resolveWeightLbs(editWeight, weight.lbs ?? entry.weight, unit),
      notes: editNotes.trim(),
      logged_at: dayToInstant(editDate, entry.logged_at),
    })
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    setLog(updated)
    setEditing(false)
  }, t('common.saveFailed'))

  // `badWeight` is what this screen can say about the value in the box; the hook carries
  // what the server said. The entry is passed to run() because the guard above is what
  // proves it is not null.
  const handleSave = () => {
    if (!log || saveEdit.busy) return
    const w = parseFloat(editWeight)
    const wErr = weightError(w, unit)
    if (wErr) {
      setBadWeight(w)
      return
    }
    setBadWeight(null)
    void saveEdit.run(log)
  }

  // The catch here just closed up and left the screen unchanged, which is
  // indistinguishable from a tap that never registered. It says why now.
  const remove = useAsyncAction(async () => {
    if (!log) return
    await client.weightAPI.delete(log.id)
    goBack() // the list refetches on focus
  }, t('weight.deleteFailed'))

  const editError = badWeight == null ? '' : weightError(badWeight, unit) ?? ''

  if (loading) return <Loading />

  if (error || !log) {
    return (
      <Screen maxWidth="medium">
        <View className={`${COLUMN}flex-1 py-4`}>
          <ErrorState
            size="page"
            title={t('weight.detail.loadFailed')}
            message={error ? uiMessage(error) : t('weight.detail.gone')}
            onRetry={error && !gone ? () => { setError(null); setRetryKey((k) => k + 1) } : undefined}
            secondary={<Button title={t('weight.detail.backToWeight')} variant="secondary" onPress={goBack} />}
          />
        </View>
      </Screen>
    )
  }

  return (
    <Screen maxWidth="medium">
      <KeyboardAvoid>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 + barInset }}>
        <View className={`${COLUMN}gap-5 pb-4`}>
          <PageHeader
            back={{ onPress: goBack, label: t('weight.detail.backToWeight') }}
            action={!editing ? (
              <View className="flex-row items-center gap-2">
                <Button size="sm" variant="secondary" icon={Pencil} title={t('common.edit')} onPress={startEdit} />
                <IconButton icon={Trash2} variant="danger" size="sm" label={t('weight.detail.deleteLabel')} onPress={() => setConfirming(true)} disabled={remove.busy} />
              </View>
            ) : undefined}
          />

          {/* Hero card */}
          <Card>
            <View className="flex-row items-start gap-4">
              <View className="h-14 w-14 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
                <Scale size={28} color={accent} />
              </View>
              <View className="min-w-0 flex-1">
                <Label className="mb-1" headingLevel={Platform.OS === 'web' ? 1 : undefined}>{t('weight.detail.entryLabel')}</Label>
                {editing ? (
                  <AppText variant="bodySemibold" color="brand">{t('weight.detail.editing')}</AppText>
                ) : (
                  <>
                    <View className="flex-row items-end gap-2">
                      <AppText variant="display" style={{ fontSize: 40, lineHeight: 44, fontVariant: ['tabular-nums'] }}>{shownWeight(log.weight, shown)}</AppText>
                      <AppText variant="body" color="muted" className="mb-1.5">{wUnit}</AppText>
                    </View>
                    <AppText variant="body" color="muted" className="mt-1">
                      {formatDay(entryDay(log), 'weekdayDate')}
                    </AppText>
                    {log.notes ? (
                      <AppText variant="body" color="secondary" className="mt-2 italic">"{log.notes}"</AppText>
                    ) : null}
                  </>
                )}
              </View>
            </View>
          </Card>

          {/* Edit form */}
          {editing ? (
            <Card>
              <AppText variant="heading" className="mb-4">{t('weight.detail.editTitle')}</AppText>
              <View className="gap-4">
                {editError || saveEdit.error ? (
                  <Alert variant="error" size="compact">{editError || saveEdit.error}</Alert>
                ) : null}

                <NumberLine
                  pad={pad}
                  id="weight"
                  rule={weightRule}
                  value={editWeight}
                  onChange={setEditWeight}
                  name={t('common.weightName')}
                  unit={wUnit}
                  locked={!known}
                  size={40}
                  flush
                />

                <DateInput label={t('weight.detail.date')} value={editDate} onChange={setEditDate} maximumDate={new Date()} />

                <Field
                  label={t('common.notes')}
                  value={editNotes}
                  onChangeText={setEditNotes}
                  placeholder={t('weight.notePlaceholder')}
                  maxLength={200}
                />

                <View className="flex-row items-center gap-2 pt-1">
                  <View className="flex-1">
                    <Button title={t('common.cancel')} variant="secondary" onPress={() => { setEditing(false); setBadWeight(null) }} />
                  </View>
                  <View className="flex-1">
                    <Button title={saveEdit.busy ? t('common.saving') : t('common.save')} onPress={handleSave} loading={saveEdit.busy} disabled={!known || !(parseFloat(editWeight) > 0) || saveEdit.busy} />
                  </View>
                </View>
              </View>
            </Card>
          ) : null}
        </View>
      </ScrollView>
      {editing ? <View style={{ marginBottom: typing ? barInset : 0 }}><PadFoot pad={pad} title={t('common.save')} onPress={handleSave} disabled={!known || !(parseFloat(editWeight) > 0)} loading={saveEdit.busy} onlyTyping className="pb-2" /></View> : null}
      </KeyboardAvoid>

      <ConfirmSheet
        {...deleteConfirmProps({
          title: t('weight.deleteTitle'),
          subject: t('weight.deleteSubject', { date: formatDay(entryDay(log), 'longDate'), weight: shownWeight(log.weight, shown), unit: wUnit }),
        })}
        open={confirming}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run() }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
      {editing ? <UnitAsk /> : null}
    </Screen>
  )
}
