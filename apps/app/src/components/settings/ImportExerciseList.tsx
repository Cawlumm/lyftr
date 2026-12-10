import type { ReactNode } from 'react'
import { Pressable, View, type LayoutChangeEvent } from 'react-native'
import {
  countParams, matchHowKey, semanticInk, suggestionCount, useTranslation,
  type ImportPreviewExercise, type RowChoice, type ReviewChoices, type Translate,
} from '@lyftr/shared'
import { ActionChip, AppText, Card, Tag, TOUCH_MIN } from '../ui'
import { FoldToggle, OPTION_FOLD, useFold } from '../ui/fold'
import { interactive } from '../ui/interaction'
import { Check, ChevronRight, Link2, Plus, Search, TriangleAlert, type LucideIcon } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { equipmentLabel } from '../../utils/exerciseUtils'
import { MuscleBadge } from '../workouts/MuscleBadge'
import type { ExerciseGroup } from './ImportExerciseSummary'

interface Props {
  exercises: readonly ImportPreviewExercise[]
  choices: ReviewChoices
  /** Opens the choice sheet for a name (the "Other…" chip, and a matched row's change). */
  onOpen: (sourceName: string) => void
  /** A suggestion tapped on a row. */
  onChoose: (sourceName: string, choice: RowChoice) => void
  /** The exercise picker for a name. */
  onFind: (sourceName: string) => void
  /** The new-exercise sheet for a name (to create one, or to edit one already to be created). */
  onCreate: (sourceName: string) => void
  /** "Use suggestions": settle every row that has one. */
  onAcceptSuggestions: () => void
  /** Where each group starts, relative to this list, for a caller that scrolls to it. */
  onGroupLayout?: (group: ExerciseGroup, y: number) => void
  /** Ring the "need your choice" group: the Import button was tapped while rows are still open. */
  flash?: boolean
}

const unset: RowChoice = { kind: 'unset' }

// "2 sets in 1 workout": shared with the choice sheet, which says it again under the prompt.
export const usageLine = (e: ImportPreviewExercise, t: Translate) =>
  t('settings.data.import.exercises.row.usage', {
    sets: t('settings.data.import.exercises.row.sets', countParams(e.count)),
    workouts: t('settings.data.import.exercises.row.workouts', countParams(e.workouts)),
  })

function GroupHeader({ icon: Glyph, color, title, right }: { icon: LucideIcon; color: string; title: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-2" style={{ minHeight: TOUCH_MIN }}>
      <View className="min-w-0 flex-1 flex-row items-center gap-2">
        <View className="shrink-0"><Glyph size={16} color={color} strokeWidth={2.2} /></View>
        <AppText variant="subheading" className="shrink" accessibilityRole="header">{title}</AppText>
      </View>
      {right}
    </View>
  )
}

function Rows({ rows, children }: { rows: readonly ImportPreviewExercise[]; children: (e: ImportPreviewExercise) => ReactNode }) {
  return (
    <>
      {rows.map((e, i) => (
        <View key={e.source_name} className={i > 0 ? 'border-t border-surface-border' : ''}>{children(e)}</View>
      ))}
    </>
  )
}

// `beside` is for a name sitting in a row next to other things, where it takes the leftover width.
// Never flex-1 in a column: with no fixed height, basis 0 collapses it to nothing on native.
function Name({ exercise, beside, children }: { exercise: ImportPreviewExercise; beside?: boolean; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <View className={beside ? 'min-w-0 flex-1' : 'min-w-0'}>
      <AppText variant="bodySemibold">{exercise.source_name}</AppText>
      {children}
      <AppText variant="caption" color="muted">{usageLine(exercise, t)}</AppText>
    </View>
  )
}

function TapRow({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: TOUCH_MIN }}
      className={`flex-row items-center gap-3 py-3 active:opacity-70 ${interactive('hover:bg-surface-muted', { inset: true })}`}
    >
      {children}
    </Pressable>
  )
}

function NeedsRow({ exercise, props }: { exercise: ImportPreviewExercise; props: Props }) {
  const { t } = useTranslation()
  const name = exercise.source_name
  const top = exercise.suggestions?.[0]
  const act = (action: string) => t('settings.data.import.exercises.row.actionFor', { action, name })
  const other = t('settings.data.import.exercises.row.other')
  const find = t('settings.data.import.exercises.row.findInLyftr')
  const create = t('settings.data.import.exercises.row.createNew')
  return (
    <View className="gap-2 py-3">
      <Name exercise={exercise} />
      <View className="flex-row flex-wrap gap-2">
        {top ? (
          <>
            <ActionChip icon={Link2} label={top.name} accessibilityLabel={act(top.name)} onPress={() => props.onChoose(name, { kind: 'existing', id: top.id, name: top.name })} />
            <ActionChip tone="neutral" label={other} accessibilityLabel={act(other)} onPress={() => props.onOpen(name)} />
          </>
        ) : (
          <>
            <ActionChip icon={Search} label={find} accessibilityLabel={act(find)} onPress={() => props.onFind(name)} />
            <ActionChip icon={Plus} label={create} accessibilityLabel={act(create)} onPress={() => props.onCreate(name)} />
          </>
        )}
      </View>
    </View>
  )
}

function CreatedRow({ exercise, choice, onPress }: { exercise: ImportPreviewExercise; choice: Extract<RowChoice, { kind: 'new' }>; onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <TapRow onPress={onPress}>
      <Name exercise={exercise} beside>
        <View className="mt-1 flex-row flex-wrap items-center gap-2 pb-1">
          <MuscleBadge muscle={choice.muscle_group} pill />
          <AppText variant="caption" color="secondary">{equipmentLabel(choice.equipment)}</AppText>
        </View>
      </Name>
      <ChevronRight size={18} color={colors.txMuted} />
    </TapRow>
  )
}

function MatchedRow({ exercise, choice, onPress }: { exercise: ImportPreviewExercise; choice: RowChoice; onPress: () => void }) {
  const { t } = useTranslation()
  const lyftrName = choice.kind === 'existing' ? choice.name : exercise.match?.name ?? exercise.source_name
  const howKey = choice.kind === 'match' ? matchHowKey(exercise.match?.how) : null
  // The same name needs no arrow: it would only say the row twice.
  const same = lyftrName.trim().toLowerCase() === exercise.source_name.trim().toLowerCase()
  return (
    <TapRow onPress={onPress}>
      <Name exercise={exercise} beside>
        {same ? null : <AppText variant="caption" color="secondary">{t('settings.data.import.exercises.row.matchedTo', { name: lyftrName })}</AppText>}
      </Name>
      {howKey ? <Tag label={t(howKey)} /> : null}
    </TapRow>
  )
}

// The file's exercises in three grouped cards: what needs a choice (first, ringed amber, never
// folded, so nothing blocking is ever out of sight), what will be created, and what matched. The
// last two fold by the shared rule (fold.tsx).
export function ImportExerciseList(props: Props) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { exercises, choices, onGroupLayout, flash } = props
  const ink = semanticInk[isDark ? 'dark' : 'light']
  const choiceOf = (e: ImportPreviewExercise) => choices[e.source_name] ?? unset
  const needs = exercises.filter((e) => choiceOf(e).kind === 'unset')
  const created = exercises.filter((e) => choiceOf(e).kind === 'new')
  const matched = exercises.filter((e) => ['match', 'existing'].includes(choiceOf(e).kind))
  const createdFold = useFold(created, OPTION_FOLD)
  const matchedFold = useFold(matched, OPTION_FOLD)
  const at = (group: ExerciseGroup) => (ev: LayoutChangeEvent) => onGroupLayout?.(group, ev.nativeEvent.layout.y)
  const atNeeds = at('needs')
  const atCreated = at('created')
  const atMatched = at('matched')
  const suggestable = suggestionCount({ exercises: [...exercises] }, choices)
  const foldToggle = (f: typeof createdFold) => f.folds ? (
    <View className="items-start border-t border-surface-border pt-2"><FoldToggle open={f.open} hidden={f.hidden} onPress={f.toggle} /></View>
  ) : null

  return (
    <View className="gap-4">
      {needs.length > 0 ? (
        <View
          onLayout={atNeeds}
          className={`rounded-xl border-[1.5px] px-4 py-2 ${flash ? 'border-brand-500 bg-brand-500/10' : 'border-warning-500 bg-surface-raised'}`}
        >
          <GroupHeader
            icon={TriangleAlert}
            color={ink.warning}
            title={t('settings.data.import.exercises.needsChoice', countParams(needs.length))}
            right={suggestable >= 2 ? (
              <Pressable
                accessibilityRole="button"
                onPress={props.onAcceptSuggestions}
                style={{ minHeight: TOUCH_MIN }}
                className={`justify-center px-1 active:opacity-70 ${interactive('hover:opacity-80')}`}
              >
                <AppText variant="subheading" color="brand">{t('settings.data.import.exercises.useSuggestions', countParams(suggestable))}</AppText>
              </Pressable>
            ) : undefined}
          />
          <Rows rows={needs}>{(e) => <NeedsRow exercise={e} props={props} />}</Rows>
        </View>
      ) : null}
      {created.length > 0 ? (
        <Card className="py-2" onLayout={atCreated}>
          <GroupHeader icon={Plus} color={ink.info} title={t('settings.data.import.exercises.willCreate', countParams(created.length))} />
          <Rows rows={createdFold.shown}>
            {(e) => <CreatedRow exercise={e} choice={choiceOf(e) as Extract<RowChoice, { kind: 'new' }>} onPress={() => props.onCreate(e.source_name)} />}
          </Rows>
          {foldToggle(createdFold)}
        </Card>
      ) : null}
      {matched.length > 0 ? (
        <Card className="py-2" onLayout={atMatched}>
          <GroupHeader icon={Check} color={ink.success} title={t('settings.data.import.exercises.matched', countParams(matched.length))} />
          <Rows rows={matchedFold.shown}>
            {(e) => <MatchedRow exercise={e} choice={choiceOf(e)} onPress={() => props.onOpen(e.source_name)} />}
          </Rows>
          {foldToggle(matchedFold)}
        </Card>
      ) : null}
    </View>
  )
}
