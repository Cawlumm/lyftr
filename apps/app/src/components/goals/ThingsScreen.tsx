// Your things: the plates earned, what he has, and what comes next in outline with how to get it.
import { Image, ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { AppText, Button, Loading, PageHeader, Screen, SettingsGroup, SettingsRow, Toggle, scrollBleed, COMPACT_MAX_FONT_SCALE } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { useTheme } from '../../theme/useTheme'
import { GREY_PLATE, plateColor } from './climbArt'
import { PLATE_SHAPE } from './GoalArt'
import { tones } from './colors'
import { useGoalData } from './data'
import { GEAR_SMALL, GearedMascot, hasPicture, useWorn } from './gear'
import { GearIcon } from './GearIcon'
import { GEAR } from './rewards'
import { keep, wear } from './store'
import { stepName, stepsOf } from './words'

export function ThingsScreen() {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const data = useGoalData()
  const worn = useWorn()
  if (!data.ready) return <Loading sky />
  const c = tones(isDark)
  const { plates, gear } = data.earned
  // Every goal begun, each with all its steps.
  const shelves = Object.values(data.states).map((s) => s.goal)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/goal' as Href))

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View className="gap-6">
          <PageHeader back={{ onPress: back, label: t('common.goBack') }} title={t('goals.things.title')} />
          {data.unsaved ? <AppText variant="caption" accessibilityRole="alert">{t('goals.things.unsaved')}</AppText> : null}
          <View className="items-center"><GearedMascot pose="mascotLookup" size={170} worn={worn} /></View>

          {shelves.length ? (
            <SettingsGroup title={t('goals.things.plates')}>
              {shelves.map((goal) => (
                <View key={goal} className="flex-row flex-wrap py-2" style={{ rowGap: 12 }}>
                  {Array.from({ length: stepsOf(goal) }, (_, i) => i + 1).map((step) => {
                    const mine = plates.some((p) => p.goal === goal && p.step === step)
                    const names = { goal: t(`goals.name.${goal}`), name: stepName(t, goal, step) }
                    return (
                      <View key={step} testID={`goal-shelf-${goal}-${step}`} accessible accessibilityLabel={t(mine ? 'goals.things.plateSays' : 'goals.things.plateComing', names)} className="w-1/4 items-center gap-1 px-0.5">
                        <Image source={mine ? plateColor(step) : GREY_PLATE} resizeMode="contain" style={{ width: 68, height: 68 * PLATE_SHAPE, opacity: mine ? 1 : 0.7 }} {...HIDDEN} />
                        {/* Four to a row: past this a long word has no room in its column. */}
                        <AppText variant="caption" color={mine ? 'primary' : 'secondary'} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-center" {...HIDDEN}>{names.name}</AppText>
                      </View>
                    )
                  })}
                </View>
              ))}
            </SettingsGroup>
          ) : null}

          <SettingsGroup title={t('goals.things.gear')}>
            {GEAR.map((g) => {
              const has = gear.includes(g)
              const on = data.worn.includes(g)
              const name = t(`goals.gear.${g}.name`)
              return (
                <View key={g} testID={`goal-gear-${g}`} className="flex-row flex-wrap items-center gap-3 py-2">
                  <View className="h-12 w-12 items-center justify-center rounded-2xl border-2" style={has ? { backgroundColor: c.pick, borderColor: c.pick } : { borderColor: c.edge, borderStyle: 'dashed' }} {...HIDDEN}>
                    {has && GEAR_SMALL[g] ? <Image source={GEAR_SMALL[g]} resizeMode="contain" style={{ width: 40, height: 40 }} /> : <GearIcon gear={g} color={has ? c.pickInk : c.edge} />}
                  </View>
                  <View className="min-w-[160px] flex-1">
                    <AppText variant="subheading">{name}</AppText>
                    <AppText variant="caption">{has ? t(on ? 'goals.things.worn' : `goals.gear.${g}.line`) : t('goals.things.notYet', { how: t(`goals.gear.${g}.how`) })}</AppText>
                  </View>
                  {has && hasPicture(g) ? <Button size="sm" variant="secondary" title={t(on ? 'goals.things.takeOff' : 'goals.things.wear')} accessibilityLabel={`${t(on ? 'goals.things.takeOff' : 'goals.things.wear')}, ${name}`} onPress={() => wear(g, !on)} /> : null}
                </View>
              )
            })}
            <SettingsRow label={t('goals.things.show')} divider right={<Toggle value={data.showGear} onValueChange={(showGear) => keep({ showGear })} accessibilityLabel={t('goals.things.show')} />} />
          </SettingsGroup>

          <Button title={t('goals.choose.other')} variant="secondary" onPress={() => { keep({ current: null }); back() }} />
        </View>
      </ScrollView>
    </Screen>
  )
}
