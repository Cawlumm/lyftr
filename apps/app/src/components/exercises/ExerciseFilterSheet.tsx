import { useEffect, useId, useState } from 'react'
import { Image, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import Body, { type Slug } from 'react-native-body-highlighter'
import {
  EXERCISE_FILTER_EQUIPMENT, activeFilterCount, equipmentLabel, muscleChipLabel, useTranslation,
  type FilterGroup, type FilterValues,
} from '@lyftr/shared'
import { AppText, Button, Sheet, SheetHead, Toggle, interactive } from '../ui'
import { OptionChip } from '../ui/IconTileGroup'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey } from '../ui/objects'
import { TOUCH_MIN } from '../ui/interaction'
import { haptic } from '../../lib/haptics'
import { client } from '../../lib/lyftr'
import { bodySlugToMuscle, muscleToBodySlugs } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { bodyFigure, withRest } from '../workouts/bodyFigure'
import { partFilter, partOf, type BodyPart } from './words'

const OBJECT: Record<(typeof EXERCISE_FILTER_EQUIPMENT)[number], ObjectKey> = {
  'body-only': 'bodyweight', barbell: 'barbell', dumbbell: 'dumbbell', machine: 'bench', cable: 'cable', kettlebells: 'kettlebell', bands: 'bands',
}
const MOST = 100
const SIDES = ['front', 'back'] as const

// How many the list will hold, for the button: one page of each list is asked for, so past a page it
// says "100+". Null while unknown.
function useMatches(open: boolean, params: { q?: string; muscle?: string | null; equipment?: string | null }, mine: boolean, ownToo: boolean) {
  const [count, setCount] = useState<{ n: number; more: boolean } | null>(null)
  const { q, muscle, equipment } = params
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setCount(null)
    const query = { limit: MOST, ...(q ? { q } : {}), ...(muscle ? { muscle_group: muscle } : {}), ...(equipment ? { equipment } : {}) }
    const lists = [
      ...(mine ? [] : [client.exerciseAPI.list(query)]),
      // A server that ignored mine=true answers with the catalog; none of it is counted as ours.
      ...(mine || ownToo ? [client.exerciseAPI.list({ ...query, mine: true }).then((l) => (l ?? []).filter((e) => e.is_custom))] : []),
    ]
    Promise.all(lists)
      .then((found) => {
        if (cancelled) return
        setCount({ n: found.reduce((n, l) => n + (l ?? []).length, 0), more: found.some((l) => (l ?? []).length >= MOST) })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [open, q, muscle, equipment, mine, ownToo])
  return count
}

export function ExerciseFilterSheet({ open, query, groups, parts, values, onChange, onReset, onClose }: {
  open: boolean
  query: string
  groups: readonly FilterGroup[]
  parts: readonly BodyPart[]
  values: FilterValues
  onChange: (key: string, value: string | null) => void
  onReset: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const titleId = useId()
  const figure = bodyFigure(isDark)
  const { muscle, equipment, show } = values
  const mineOffered = groups.some((g) => g.key === 'show')
  const matches = useMatches(open, { q: query.trim(), muscle, equipment }, show === 'mine', mineOffered)
  const part = partOf(muscle)
  const slugs = muscle ? muscle.split(',').flatMap(muscleToBodySlugs) : []
  const data = slugs.map((slug) => ({ slug: slug as Slug, intensity: 2 }))
  const pick = (key: string, value: string | null) => { haptic.select(); onChange(key, value) }
  const pickFigure = (slug?: string) => {
    const m = bodySlugToMuscle(slug)
    if (m) pick('muscle', muscle === m ? null : m)
  }
  const chip = (label: string, on: boolean, onPress: () => void, key: string) => (
    <OptionChip key={key} accessibilityRole="button" accessibilityState={{ selected: on }} label={label} on={on} onPress={onPress} />
  )
  const togglePart = (p: BodyPart) => pick('muscle', part?.value === p.value && muscle === partFilter(p) ? null : partFilter(p))
  // One muscle of the part on, and off again to the whole part.
  const toggleMuscle = (m: string) => pick('muscle', muscle === m && part ? partFilter(part) : m)
  const toggleEquipment = (value: string) => pick('equipment', equipment === value ? null : value)
  const setMine = (v: boolean) => onChange('show', v ? 'mine' : null)
  const action = !matches
    ? t('filters.done')
    : t(matches.more ? 'exercises.browse.showMore' : 'exercises.browse.show', { count: matches.n })

  return (
    <Sheet open={open} onClose={onClose} haptic="selection" labelledBy={titleId} width="lg">
      <SheetHead
        title={t('filters.title')}
        titleId={titleId}
        onClose={onClose}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('filters.reset')}
            accessibilityState={{ disabled: activeFilterCount(groups, values) === 0 }}
            onPress={() => { haptic.select(); onReset() }}
            disabled={activeFilterCount(groups, values) === 0}
            style={{ minHeight: TOUCH_MIN, minWidth: TOUCH_MIN }}
            className={`items-center justify-center rounded-lg px-2 active:opacity-60 ${interactive('hover:opacity-70')}`}
          >
            <AppText variant="bodySemibold" color={activeFilterCount(groups, values) === 0 ? 'muted' : 'brand'}>{t('filters.reset')}</AppText>
          </Pressable>
        }
      />
      <ScrollView style={{ maxHeight: height * 0.62 }} contentContainerClassName="gap-4 px-[22px] py-2">
        {/* Touch and mouse only: the chips below are the same choice for a screen reader and keys. */}
        <View testID="filter-figure" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="flex-row justify-center gap-6">
          {SIDES.map((side) => (
            <Body key={side} side={side} scale={0.55} data={withRest(data, figure.rest)} colors={figure.colors} defaultFill={figure.rest} border="none" onBodyPartPress={(p) => pickFigure(p.slug)} />
          ))}
        </View>
        <View role="group" aria-label={t('exercises.browse.muscle')} className="flex-row flex-wrap gap-2">
          {parts.map((p) => {
            const on = part?.value === p.value
            return chip(t(p.labelKey), on, () => togglePart(p), p.value)
          })}
        </View>
        {part && part.muscles.length > 1 ? (
          <View role="group" aria-label={t('exercises.browse.oneMuscle', { part: t(part.labelKey) })} className="flex-row flex-wrap gap-2">
            {part.muscles.map((m) => chip(muscleChipLabel(m), muscle === m, () => toggleMuscle(m), m))}
          </View>
        ) : null}
        <AppText variant="subheading">{t('exercises.browse.equipment')}</AppText>
        <View className="flex-row flex-wrap gap-2">
          {EXERCISE_FILTER_EQUIPMENT.map((value) => {
            const on = equipment === value
            const label = equipmentLabel(value)
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={label}
                {...(Platform.OS === 'web' ? { 'aria-pressed': on } : {})}
                onPress={() => toggleEquipment(value)}
                style={{ flexBasis: '30%', flexGrow: 1 }}
                className={`items-center rounded-2xl border px-1 py-2 active:opacity-70 ${on ? 'border-2 border-cta bg-surface-raised' : 'border-surface-border bg-surface-raised'} ${interactive('hover:bg-surface-muted')}`}
              >
                <Image source={OBJECT_IMAGES[OBJECT[value]]} resizeMode="contain" style={{ width: 46, height: 46 }} />
                <AppText variant="caption" className="text-center">{label}</AppText>
              </Pressable>
            )
          })}
        </View>
        {mineOffered ? (
          <View className="min-h-11 flex-row items-center justify-between gap-3">
            <AppText variant="bodySemibold" className="min-w-0 flex-1">{t('exercises.browse.onlyMine')}</AppText>
            <Toggle value={show === 'mine'} onValueChange={setMine} accessibilityLabel={t('exercises.browse.onlyMine')} />
          </View>
        ) : null}
      </ScrollView>
      <View className="px-[22px] pt-3">
        <Button title={action} onPress={onClose} />
      </View>
    </Sheet>
  )
}
