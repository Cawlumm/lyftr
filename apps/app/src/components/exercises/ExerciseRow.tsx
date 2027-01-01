import { memo } from 'react'
import { Image, Pressable, View, useWindowDimensions } from 'react-native'
import { router, type Href } from 'expo-router'
import { hasEquipmentToShow, shortExerciseName, useTranslation, type Exercise } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, interactive, linkProps } from '../ui'
import { Check, ChevronRight, Play, Plus } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { equipmentLabel, muscleChipLabel } from '../../utils/exerciseUtils'
import { ExerciseImage } from '../workouts/ExerciseImage'
import { exerciseObject } from '../workouts/HowTo'
import { cataloguePhoto } from '../workouts/cataloguePhoto'
import { useFigure } from '../figures/useFigure'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { LiftThing, type Lift, type Plates } from './LiftThing'

export const exercisePath = (id: number) => `/workouts/exercise/${id}`

/** What this person has done with an exercise, already in their notation. */
export interface Done {
  value: string
  spoken: string
  day: string
  lift?: Lift
}

/** A row that is picked from instead of opening the exercise. */
export interface Pick {
  onPick: (exercise: Exercise) => void
  /** The picture shows how it is done. */
  onLook: (exercise: Exercise) => void
  /** Given where several can be taken at once: the round button at the end. */
  onTick?: (exercise: Exercise) => void
  ticked?: boolean
}

// Picture, name, and either your best with its day and what it is done with, or muscle and
// equipment. Memoised: a keystroke in the search box must not re-render hundreds of rows.
export const ExerciseRow = memo(function ExerciseRow({ exercise, done, plates, card = false, pick }: {
  exercise: Exercise
  done?: Done
  plates: Plates
  /** In the wide grid a row is a card of its own. */
  card?: boolean
  pick?: Pick
}) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const { fontScale, width } = useWindowDimensions()
  const { figure, figureWaits, body } = useFigure(exercise)
  // Something moves on looking: the figure, else (web only) the catalogue's two photos. The body and a
  // person's own photo stand still.
  const plays = !!figure || (!figureWaits && !body && !exercise.is_custom && !!cataloguePhoto(exercise.image_url_end))
  const equipment = hasEquipmentToShow(exercise.equipment) ? equipmentLabel(exercise.equipment).toLocaleLowerCase() : null
  const what = [exercise.is_custom ? t('exercises.browse.yoursMark') : null, muscleChipLabel(exercise.muscle_group), equipment].filter(Boolean).join(', ')
  const label = [exercise.name, exercise.is_custom ? t('exercises.custom.badge') : null, muscleChipLabel(exercise.muscle_group), equipment, done ? t('exercises.browse.bestRow', { set: done.spoken, day: done.day }) : null].filter(Boolean).join(', ')
  // At large text, or on a narrow window, the name takes the room the drawing had.
  const drawn = !!done?.lift && fontScale <= COMPACT_MAX_FONT_SCALE && width >= 350
  const picture = (
      <ExerciseImage sky exercise={exercise} url={exercise.image_url} photo={{ exerciseId: exercise.id, photoId: exercise.photo_id }} size="hero" fallback={exercise.is_custom ? (
        // One of your own with no photo stands as the thing it is done with.
        <View className="h-14 w-14 items-center justify-center rounded-xl bg-brand-500/10">
          <Image source={OBJECT_IMAGES[exerciseObject(exercise)]} resizeMode="contain" style={{ width: 46, height: 46 }} />
        </View>
      ) : undefined} />
  )
  const words = (
      <View className="min-w-0 flex-1">
        <AppText variant="subheading" numberOfLines={3}>{shortExerciseName(exercise.name)}</AppText>
        <AppText variant="body" color="secondary" className="text-[14px]" numberOfLines={2}>
          {done ? <><AppText variant="bodySemibold" className="text-[14px]">{done.value}</AppText>{`, ${done.day}`}</> : what}
        </AppText>
      </View>
  )
  if (pick) {
    return (
      // Three targets side by side: the picture shows how it is done, the words take it, the round
      // button gathers it with others. None is inside another: on web a button cannot hold buttons.
      <View className="min-h-[72px] flex-row items-center gap-3">
        <Pressable testID={`exercise-picker-look-${exercise.id}`} accessibilityRole="button" accessibilityLabel={t('workouts.howTo.open', { name: exercise.name })} onPress={() => pick.onLook(exercise)} className={`py-2 active:opacity-60 ${interactive('hover:opacity-80')}`}>
          {picture}
          {plays ? (
            <View testID="exercise-row-plays" className="absolute bottom-1 right-[-4px] h-5 w-5 items-center justify-center rounded-full bg-surface-raised">
              <Play size={10} color={accent} />
            </View>
          ) : null}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => pick.onPick(exercise)} className={`min-h-[72px] min-w-0 flex-1 justify-center py-2 ${PRESS.row} ${interactive('hover:bg-surface-muted/60', { inset: true })}`}>
          {words}
        </Pressable>
        {pick.onTick ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('exercises.picker.tick', { name: exercise.name })}
            accessibilityState={{ selected: !!pick.ticked }}
            aria-pressed={!!pick.ticked}
            onPress={() => pick.onTick!(exercise)}
            className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${pick.ticked ? 'bg-cta' : ''}`}
          >
            {pick.ticked ? <Check size={20} color={colors.ctaInk} strokeWidth={2.6} /> : <Plus size={22} color={colors.txPrimary} />}
          </Pressable>
        ) : null}
      </View>
    )
  }

  return (
    <Pressable
      accessibilityLabel={label}
      {...linkProps(exercisePath(exercise.id), () => router.push(exercisePath(exercise.id) as unknown as Href))}
      className={`min-h-[72px] flex-row items-center gap-3 py-2 ${card
        ? `${PRESS.card} rounded-2xl border border-surface-border bg-surface-raised px-3 ${interactive('hover:border-brand-500/40')}`
        : `${PRESS.row} ${interactive('hover:bg-surface-muted/60', { inset: true })}`}`}
    >
      {picture}
      {words}
      {drawn ? <LiftThing lift={done!.lift!} plates={plates} /> : done ? null : <ChevronRight size={16} color={colors.txMuted} />}
    </Pressable>
  )
})
