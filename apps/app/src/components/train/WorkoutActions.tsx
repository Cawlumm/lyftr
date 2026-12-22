import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { CardActions, ConfirmSheet, deleteConfirmProps } from '../ui'
import { Edit2, Trash2 } from '../ui/icons'
import { client } from '../../lib/lyftr'
import { useBreakpoint } from '../../lib/useBreakpoint'

// Edit and delete on the bar itself, where a mouse reveals them (web from sm). On a phone both are on
// the workout's page, the same taps away. The bar around it carries the `group` class.
export function WorkoutActions({ id, name, onDeleted }: { id: number; name: string; onDeleted: () => void }) {
  const { t } = useTranslation()
  const { sm } = useBreakpoint()
  const [confirming, setConfirming] = useState(false)
  const remove = useAsyncAction(async () => {
    await client.workoutAPI.delete(id)
    onDeleted()
  }, t('workouts.deleteFailed'))
  if (!sm) return null
  return (
    <View style={{ position: 'absolute', right: 0, top: -12 }}>
      <CardActions
        label={t('workouts.card.optionsNamed', { name })}
        disabled={remove.busy}
        items={[
          { label: t('common.edit'), namedLabel: t('workouts.card.editNamed', { name }), icon: Edit2, onSelect: () => router.push(`/workouts/${id}/edit`) },
          { label: t('common.delete'), namedLabel: t('workouts.card.deleteNamed', { name }), icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
        ]}
      />
      <ConfirmSheet
        {...deleteConfirmProps({ title: t('workouts.deleteConfirmTitle'), name })}
        open={confirming}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run() }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </View>
  )
}
