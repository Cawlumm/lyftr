import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { ActionSheet, AppText } from '../ui'
import { Plus, Scale, Utensils } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'

// The way in to what this person does not track yet: food, body weight, or both. No numbers here:
// a target nobody chose is not theirs.
export function TrackCard({ food, weight, onLogWeight }: { food: boolean; weight: boolean; onLogWeight: () => void }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const [open, setOpen] = useState(false)
  if (!food && !weight) return null
  const logFood = () => router.navigate('/nutrition/log')
  const title = t(food && weight ? 'home.track.both' : food ? 'home.track.food' : 'home.track.weight')
  return (
    <>
      <Pressable
        testID="home-track"
        accessibilityRole="button"
        onPress={() => { haptic.select(); if (food && weight) setOpen(true); else if (food) logFood(); else onLogWeight() }}
        className={`flex-row items-center gap-3.5 rounded-[20px] border border-surface-border bg-surface-raised px-[18px] py-4 ${PRESS.card} ${interactive('hover:bg-surface-muted')}`}
      >
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-brand-500/15">
          <Plus size={20} color={accent} />
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{title}</AppText>
          <AppText variant="caption" color="secondary" className="mt-0.5 text-[13px]">{t('home.track.hint')}</AppText>
        </View>
      </Pressable>
      <ActionSheet
        open={open}
        subtitle={title}
        onClose={() => setOpen(false)}
        actions={[
          { label: t('home.track.logFood'), icon: Utensils, onPress: logFood },
          { label: t('home.track.logWeight'), icon: Scale, onPress: onLogWeight },
        ]}
      />
    </>
  )
}
