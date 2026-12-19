import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { View, type ScrollViewInstance, type LayoutChangeEvent } from 'react-native'
import { router, usePreventRemove } from 'expo-router'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import {
  acceptSuggestions, apiErrorCode, countParams, blockerKey, buildOptions, carryChoices, choicesChanged, formatDay, importCount,
  importErrorMessage, isSkippedWarning, initialChoices, previewErrorMessage, previewOptions, resultSummary, reviewBlockers, useTranslation, warningText,
  type ImportBlocker, type ImportDateOrder, type ImportDistanceUnit, type ImportPreviewExercise, type ImportResult, type ImportUnit, type ResultSummary,
  type ReviewChoices, type RowChoice,
} from '@lyftr/shared'
import { ActivityIndicator } from 'react-native'
import { Alert, AppText, Card, FieldHeader, FormPage, IconTileGroup, RequiredLegend, useDiscardGuard } from '../ui'
import { CalendarDays, Route, Scale } from '../ui/icons'
import { client } from '../../lib/lyftr'
import { useImportDraft } from '../../stores/importDraft'
import { useTheme } from '../../theme/useTheme'
import { ExercisePicker } from '../workouts/ExercisePicker'
import { ImportChoiceSheet } from './ImportChoiceSheet'
import { ImportExerciseList } from './ImportExerciseList'
import { ImportExerciseSummary, type ExerciseGroup } from './ImportExerciseSummary'
import { ImportNewExerciseSheet } from './ImportNewExerciseSheet'
import { ImportResultView } from './ImportResultView'
import { ImportRunning } from './ImportRunning'
import { ImportSummaryCard } from './ImportSummaryCard'

const KEEP_AWAKE_TAG = 'lyftr-import'
const SCROLL_MARGIN = 12
const FLASH_MS = 1600
const UNMAPPED = 'IMPORT_EXERCISES_UNMAPPED'

// The review page of an import: what the file holds, what it could not say (unit, date order),
// what to do with each exercise, and the one action. Once it has run, the same page shows the
// result, so Back never lands on a form that has already been spent.
export function ImportReview() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const file = useImportDraft((s) => s.file)
  const preview = useImportDraft((s) => s.preview)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [summary, setSummary] = useState<ResultSummary | null>(null)

  // No draft (a reload, a deep link): there is nothing to review, so go back to Import & export.
  useEffect(() => {
    if (!file && !result) router.replace('/settings/data')
  }, [file, result])

  // Leaving drops the file. Deferred a tick so a development remount (cleanup, then setup) does
  // not throw away a live page's draft. A run still reading the file settles first: `run` drops it then.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      // Only the draft this page held: a file picked since is the next page's.
      const held = useImportDraft.getState().file
      setTimeout(() => {
        if (!live.current && !runningRef.current && useImportDraft.getState().file === held) useImportDraft.getState().clear()
      }, 0)
    }
  }, [])

  // What the first preview asked for. Once a choice is sent the server stops asking, so the
  // pickers and the request keep going by this, not by the re-run preview.
  const [asked, setAsked] = useState(() => ({ unit: !!preview?.needs_unit, distanceUnit: !!preview?.needs_distance_unit, dateOrder: !!preview?.needs_date_order }))
  const [unit, setUnit] = useState<ImportUnit | null>(null)
  const [distanceUnit, setDistanceUnit] = useState<ImportDistanceUnit | null>(null)
  const [dateOrder, setDateOrder] = useState<ImportDateOrder | null>(null)
  const [choices, setChoices] = useState<ReviewChoices>(() => (preview ? initialChoices(preview) : {}))
  const [dateBusy, setDateBusy] = useState(false)
  const [dateFailure, setDateFailure] = useState<{ cause: unknown } | null>(null)
  const [running, setRunning] = useState(false)
  const [leaveNote, setLeaveNote] = useState(false)
  const runningRef = useRef(false)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const [newFor, setNewFor] = useState<string | null>(null)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const pos = useRef({ ask: 0, unit: 0, distanceUnit: 0, dateOrder: 0, exercises: 0, list: 0, needs: 0, created: 0, matched: 0 })
  const [flash, setFlash] = useState<ImportBlocker | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(flashTimer.current), [])

  const dirty = !result && !!preview && (choicesChanged(preview, choices) || unit !== null || distanceUnit !== null || dateOrder !== null)
  const guard = useDiscardGuard(dirty && !running)

  // A run cannot be cancelled: leaving would orphan it, and what it did could not be seen. Every
  // way out (header Back, Android back, iOS swipe, a browser Back) says to stay instead.
  usePreventRemove(running, () => setLeaveNote(true))

  // A backgrounded app drops the request, so the screen stays on while it runs.
  useEffect(() => {
    if (!running) return
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {})
    return () => { deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {}) }
  }, [running])

  const byName = useMemo(() => new Map((preview?.exercises ?? []).map((e) => [e.source_name, e])), [preview])
  const set = (name: string, choice: RowChoice) => setChoices((p) => ({ ...p, [name]: choice }))
  const scrollTo = (y: number) => scrollRef.current?.scrollTo({ y: Math.max(0, y - SCROLL_MARGIN), animated: true })
  const groupY = (g: ExerciseGroup) => pos.current.exercises + pos.current.list + pos.current[g]
  const scrollToNeeds = () => scrollTo(groupY('needs'))
  // A tap on the disabled action: take the person to the first thing it is waiting for and ring it.
  const showFirstUnmet = (first: ImportBlocker | undefined) => {
    if (!first || first === 'nothing_new') return
    scrollTo(first === 'unit' ? pos.current.ask + pos.current.unit : first === 'distance_unit' ? pos.current.ask + pos.current.distanceUnit : first === 'date_order' ? pos.current.ask + pos.current.dateOrder : groupY('needs'))
    setFlash(first)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS)
  }
  const ring = (b: ImportBlocker) => `-mx-2 rounded-xl border-2 px-2 py-1 ${flash === b ? 'border-accent bg-brand-500/10' : 'border-transparent'}`
  const place = (k: 'ask' | 'unit' | 'distanceUnit' | 'dateOrder' | 'exercises' | 'list') => (ev: LayoutChangeEvent) => { pos.current[k] = ev.nativeEvent.layout.y }
  const placeAsk = place('ask')
  const placeUnit = place('unit')
  const placeDistanceUnit = place('distanceUnit')
  const placeDateOrder = place('dateOrder')
  const placeExercises = place('exercises')
  const placeList = place('list')

  // The date order changes how the file reads (its range and what is already held), so the
  // preview is asked again; the person's exercise choices ride over to the new one.
  const pickDateOrder = async (order: ImportDateOrder) => {
    if (!file || dateBusy) return
    const before = dateOrder
    setDateOrder(order)
    setDateBusy(true)
    setDateFailure(null)
    try {
      const next = await client.importAPI.preview(file.part, previewOptions(unit, order, distanceUnit))
      // The person may have left, or picked another file, while this was out: it is not theirs now.
      if (useImportDraft.getState().file !== file) return
      useImportDraft.getState().setPreview(file, next)
      setAsked((a) => ({ unit: a.unit || next.needs_unit, distanceUnit: a.distanceUnit || !!next.needs_distance_unit, dateOrder: a.dateOrder || next.needs_date_order }))
      setChoices((p) => carryChoices(next, p))
    } catch (cause) {
      setDateOrder(before)
      setDateFailure({ cause })
    } finally {
      setDateBusy(false)
    }
  }

  const run = async () => {
    if (!file || !preview || running) return
    const state = { preview: { ...preview, needs_unit: asked.unit, needs_distance_unit: asked.distanceUnit, needs_date_order: asked.dateOrder }, unit, distanceUnit, dateOrder, choices }
    if (reviewBlockers(state).length > 0) return
    runningRef.current = true
    setRunning(true)
    setFailure(null)
    try {
      const done = await client.importAPI.run(file.part, buildOptions(state))
      guard.allowLeave()
      setSummary(resultSummary(preview, choices))
      setResult(done)
      useImportDraft.getState().clear()
    } catch (cause) {
      setFailure({ cause })
      if (apiErrorCode(cause) === UNMAPPED) scrollToNeeds()
    } finally {
      runningRef.current = false
      setRunning(false)
      setLeaveNote(false)
      // The page was left while this ran (a tab tap): its unmount cleanup waited for this.
      if (!live.current && useImportDraft.getState().file === file) useImportDraft.getState().clear()
    }
  }

  const goData = () => router.replace('/settings/data')

  if (result) {
    return (
      <FormPage
        title={t('settings.data.import.result.title')}
        onBack={goData}
        primary={{ label: t('settings.data.import.result.view'), onPress: () => router.replace('/workouts') }}
        secondary={{ label: t('settings.data.import.result.done'), onPress: goData }}
      >
        <ImportResultView result={result} summary={summary} />
      </FormPage>
    )
  }
  if (!file || !preview) return null

  const blockers = reviewBlockers({ preview: { ...preview, needs_unit: asked.unit, needs_distance_unit: asked.distanceUnit, needs_date_order: asked.dateOrder }, unit, distanceUnit, dateOrder, choices })
  const allDupes = blockers[0] === 'nothing_new'
  const datesPending = asked.dateOrder && (!dateOrder || dateBusy)
  const anyAsked = asked.unit || asked.distanceUnit || asked.dateOrder
  const count = importCount(preview)
  const activeExercise: ImportPreviewExercise | null = (active && byName.get(active)) || null
  const pickExercise: ImportPreviewExercise | null = (pickFor && byName.get(pickFor)) || null
  const newExercise: ImportPreviewExercise | null = (newFor && byName.get(newFor)) || null
  const newCurrent = newExercise && choices[newExercise.source_name]?.kind === 'new' ? (choices[newExercise.source_name] as Extract<RowChoice, { kind: 'new' }>) : null
  const firstUnmet = blockers[0] === 'nothing_new' ? undefined : blockers[0]
  const warnings = preview.warnings ?? []
  const noteVariant = warnings.some(isSkippedWarning) ? 'warning' : 'info'
  const errorText = failure ? importErrorMessage(failure.cause, t, 'settings.data.import.failed') : null
  const resultingRange = dateOrder && !dateBusy && preview.first_date
    ? t('settings.data.import.dateOrder.range', { from: formatDay(preview.first_date, 'monthDayYear'), to: formatDay(preview.last_date, 'monthDayYear') })
    : null

  return (
    <FormPage
      title={t('settings.data.import.page.title')}
      onBack={running ? () => setLeaveNote(true) : goData}
      guard={guard}
      scrollRef={scrollRef}
      error={errorText}
      hint={running || !firstUnmet ? null : t(blockerKey(firstUnmet))}
      primary={allDupes ? { label: t('settings.data.import.result.done'), onPress: goData } : {
        label: datesPending ? t('settings.data.import.submitPlain') : t('settings.data.import.submit', countParams(count)),
        busyLabel: t('settings.data.import.importing.busy'),
        onPress: () => { void run() },
        busy: running,
        disabled: blockers.length > 0 || dateBusy,
        onDisabledPress: () => showFirstUnmet(firstUnmet),
      }}
      // After an error the row is the import button alone, which is the retry: a Cancel or a
      // Try again beside it wraps its label at 320. Back (through the discard guard) still leaves.
      secondary={errorText || running || allDupes ? undefined : { label: t('common.cancel'), onPress: goData }}
    >
      {running ? (
        <ImportRunning name={file.name} workouts={count} firstDate={preview.first_date} lastDate={preview.last_date} leaveNote={leaveNote} />
      ) : (
        <>
          <ImportSummaryCard name={file.name} preview={preview} count={count} datesPending={datesPending} showPlan={!allDupes} />

          {allDupes ? (
            <Alert variant="info" size="compact">
              <AppText variant="bodySemibold">{t('settings.data.import.summary.nothingNew.title')}</AppText>
              {'\n'}{t('settings.data.import.summary.nothingNew.body', countParams(preview.workouts))}
            </Alert>
          ) : null}

          {!allDupes && warnings.length > 0 ? (
            <Alert variant={noteVariant} size="compact">
              <AppText variant="bodySemibold">{t('settings.data.import.notes.title')}</AppText>
              {warnings.map((w, i) => <Fragment key={`${w.code}-${w.detail ?? ''}-${i}`}>{'\n'}{warningText(w, t)}</Fragment>)}
            </Alert>
          ) : null}

          {!allDupes && anyAsked ? (
            <View className="gap-2" onLayout={placeAsk}>
              <View className="flex-row items-center justify-between gap-3">
                <AppText variant="heading">{t('settings.data.import.ask.title')}</AppText>
                <RequiredLegend />
              </View>
              <Card className="gap-4">
                {asked.unit ? (
                  <View className={ring('unit')} onLayout={placeUnit}>
                    <FieldHeader icon={Scale} label={t('settings.data.import.unit.label')} required />
                    <IconTileGroup
                      label={t('settings.data.import.unit.label')}
                      options={[{ value: 'kg', label: t('settings.data.import.unit.kg') }, { value: 'lb', label: t('settings.data.import.unit.lb') }]}
                      value={unit}
                      onChange={setUnit}
                    />
                    <AppText variant="caption" color="muted" className="mt-2">{t('settings.data.import.unit.help')}</AppText>
                  </View>
                ) : null}
                {asked.unit && (asked.distanceUnit || asked.dateOrder) ? <View className="h-px bg-surface-border" /> : null}
                {asked.distanceUnit ? (
                  <View className={ring('distance_unit')} onLayout={placeDistanceUnit}>
                    <FieldHeader icon={Route} label={t('settings.data.import.distanceUnit.label')} required />
                    <IconTileGroup
                      label={t('settings.data.import.distanceUnit.label')}
                      options={[{ value: 'km', label: t('settings.data.import.distanceUnit.km') }, { value: 'mi', label: t('settings.data.import.distanceUnit.mi') }]}
                      value={distanceUnit}
                      onChange={setDistanceUnit}
                    />
                    <AppText variant="caption" color="muted" className="mt-2">{t('settings.data.import.distanceUnit.help')}</AppText>
                  </View>
                ) : null}
                {asked.distanceUnit && asked.dateOrder ? <View className="h-px bg-surface-border" /> : null}
                {asked.dateOrder ? (
                  <View className={ring('date_order')} onLayout={placeDateOrder}>
                    <FieldHeader icon={CalendarDays} label={t('settings.data.import.dateOrder.label')} required />
                    <IconTileGroup
                      label={t('settings.data.import.dateOrder.label')}
                      options={[{ value: 'dmy', label: t('settings.data.import.dateOrder.dmy') }, { value: 'mdy', label: t('settings.data.import.dateOrder.mdy') }]}
                      value={dateOrder}
                      onChange={(v) => { void pickDateOrder(v) }}
                    />
                    <AppText variant="caption" color="muted" className="mt-2">
                      {resultingRange ? `${t('settings.data.import.dateOrder.help')} ${resultingRange}` : t('settings.data.import.dateOrder.help')}
                    </AppText>
                    {dateBusy ? (
                      <View className="mt-2 flex-row items-center gap-2">
                        <ActivityIndicator color={accent} />
                        <AppText variant="caption" color="muted">{t('settings.data.import.dateOrder.busy')}</AppText>
                      </View>
                    ) : null}
                    {dateFailure ? (
                      <Alert variant="error" size="compact" className="mt-2">
                        {previewErrorMessage(dateFailure.cause, t, 'settings.data.import.dateOrder.failed')}
                      </Alert>
                    ) : null}
                  </View>
                ) : null}
              </Card>
            </View>
          ) : null}

          {allDupes ? null : (
            <View className="gap-3" onLayout={placeExercises}>
              <View className="flex-row items-baseline justify-between gap-3">
                <AppText variant="heading">{t('settings.data.import.exercises.title')}</AppText>
                <AppText variant="caption" color="muted">{t('settings.data.import.exercises.names', countParams((preview.exercises ?? []).length))}</AppText>
              </View>
              <ImportExerciseSummary choices={choices} onJump={(g) => scrollTo(groupY(g))} />
              <View onLayout={placeList}>
                <ImportExerciseList
                  exercises={preview.exercises ?? []}
                  choices={choices}
                  flash={flash === 'exercises'}
                  onOpen={setActive}
                  onChoose={set}
                  onFind={setPickFor}
                  onCreate={setNewFor}
                  onAcceptSuggestions={() => setChoices((p) => acceptSuggestions(preview, p))}
                  onGroupLayout={(g, y) => { pos.current[g] = y }}
                />
              </View>
            </View>
          )}
        </>
      )}

      <ImportChoiceSheet
        exercise={activeExercise}
        onClose={() => setActive(null)}
        onChoose={(c) => { if (active) set(active, c); setActive(null) }}
        onPickOther={() => { setPickFor(active); setActive(null) }}
        onCreate={() => { setNewFor(active); setActive(null) }}
      />
      <ImportNewExerciseSheet
        exercise={newExercise}
        current={newCurrent}
        onClose={() => setNewFor(null)}
        onSave={(v) => { if (newFor) set(newFor, { kind: 'new', ...v }); setNewFor(null) }}
      />
      {pickExercise ? (
        <ExercisePicker
          selectedIds={[]}
          allowCreate={false}
          title={pickExercise.source_name}
          onClose={() => setPickFor(null)}
          onSelect={(ex) => { set(pickExercise.source_name, { kind: 'existing', id: ex.id, name: ex.name }); setPickFor(null) }}
        />
      ) : null}
    </FormPage>
  )
}
