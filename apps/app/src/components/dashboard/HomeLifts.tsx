import { useEffect } from 'react'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { displayWeight, formatNumber, isFigure, rackLifts, shortExerciseName, useTranslation, weightShort } from '@lyftr/shared'
import { AppText, interactive, linkProps } from '../ui'
import { TextLink } from '../train/TextLink'
import { LiftThing } from '../train/LiftThing'
import { setSpoken, setValue } from '../progress/words'
import { useBests, useSettingsStore } from '../../lib/lyftr'

// The wide window's second column has room for the two lifts done most: each as the thing it is
// done with, and what it gained since four weeks ago.
export function HomeLifts({ unit, figures = true }: {
  unit: 'lbs' | 'kg' | ''
  /** False while the mascot is on the page: a felt figure is his colour. */
  figures?: boolean
}) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const bests = useBests((s) => s.bests)
  const sync = useBests((s) => s.sync)
  useEffect(() => { void sync() }, [sync])
  const lifts = unit && bests ? rackLifts(bests, 'm').filter((l) => figures || !isFigure(l.picture)).slice(0, 2) : []
  if (!unit || !lifts.length) return null
  return (
    <View className="gap-1">
      <View className="flex-row items-center justify-between gap-3">
        <AppText variant="heading">{t('home.lifts.title')}</AppText>
        <TextLink title={t('train.all')} label={`${t('train.all')}, ${t('nav.progress')}`} link={linkProps('/progress', () => router.navigate('/progress'))} />
      </View>
      {lifts.map((lift) => {
        const now = lift.looks.now!
        const then = lift.looks.m
        const gain = then ? displayWeight(now.weight, unit) - displayWeight(then.weight, unit) : 0
        const value = gain > 0 ? `+${formatNumber(gain)} ${weightShort(unit)}` : setValue(now, lift.bodyweight, unit, t)
        const name = shortExerciseName(lift.name)
        const href = `/workouts/exercise/${lift.exerciseId}` as Href
        return (
          <Pressable
            key={lift.exerciseId}
            {...linkProps(href as string, () => router.push(href))}
            accessibilityLabel={[name, setSpoken(now, unit, t), gain > 0 ? t('home.lifts.gain', { amount: `${formatNumber(gain)} ${weightShort(unit)}` }) : ''].filter(Boolean).join(', ')}
            className={`min-h-[64px] flex-row items-center gap-3 rounded-2xl active:opacity-70 ${interactive('hover:bg-surface-muted', { inset: true })}`}
          >
            <LiftThing picture={lift.picture} lbs={now.weight} unit={unit} settings={settings} heaviest={lift.heaviest} />
            <AppText variant="bodySemibold" numberOfLines={2} className="min-w-0 flex-1">{name}</AppText>
            <AppText variant="bodySemibold">{value}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
