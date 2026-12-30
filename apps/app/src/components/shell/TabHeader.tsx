import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useNavigation } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { PageHeader, SegmentedControl } from '../ui'
import { PROGRESS_PARTS, TRAIN_PARTS, type NavPart } from '../../lib/navTabs'
import { showPart } from '../../lib/tabStacks'
import { useSettingsStore } from '../../lib/lyftr'

const TRAIN = ['plan', 'history', 'exercises'] as const
const PROGRESS = ['training', 'body'] as const
const TRAINING_ONLY = ['training'] as const

// The title of a tab that has parts, with the switch between them. The parts are pages of their own
// (with their own addresses), so switching is a move in the tab navigator: lib/tabStacks' showPart.
function TabHeader<K extends string>({ title, parts, keys, label, on, action }: {
  title: string
  parts: Record<K, NavPart>
  keys: readonly K[]
  label: (key: K) => string
  on: K
  action?: ReactNode
}) {
  const navigation = useNavigation()
  return (
    <View className="gap-3">
      <PageHeader title={title} action={action} />
      {keys.length > 1 ? (
        <SegmentedControl
          options={keys.map((value) => ({ value, label: label(value) }))}
          value={on}
          onChange={(value) => {
            const part = parts[value]
            // The page's stack sits in the tabs, whose router knows the parts.
            navigation.getParent()?.dispatch(showPart(part.route, part.screen))
          }}
        />
      ) : null}
    </View>
  )
}

export function TrainHeader({ part, action }: { part: keyof typeof TRAIN_PARTS; action?: ReactNode }) {
  const { t } = useTranslation()
  return <TabHeader title={t('nav.train')} parts={TRAIN_PARTS} keys={TRAIN} label={(k) => t(`nav.part.${k}`)} on={part} action={action} />
}

export function ProgressHeader({ part, action }: { part: keyof typeof PROGRESS_PARTS; action?: ReactNode }) {
  const { t } = useTranslation()
  const weightHidden = useSettingsStore((s) => !!s.settings.weight_hidden)
  return (
    <TabHeader
      title={t('nav.progress')}
      parts={PROGRESS_PARTS}
      keys={weightHidden ? TRAINING_ONLY : PROGRESS}
      label={(k) => t(`nav.part.${k}`)}
      on={part}
      action={action}
    />
  )
}
