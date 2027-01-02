import type { Ref } from 'react'
import { Text, View } from 'react-native'
import { needsOwnServerUrl, useTranslation } from '@lyftr/shared'
import { ServerRow } from './ServerRow'
import { IconTileGroup, type TileOption } from '../ui'
import { Cloud, Server } from '../ui/icons'
import { useServerStore } from '../../lib/lyftr'
import type { SettleAddress } from '../../lib/useServerUrlForm'
import { useTheme } from '../../theme/useTheme'

export type HostChoice = 'cloud' | 'self'

export function useServerChoiceOptions(): TileOption<HostChoice>[] {
  const { t } = useTranslation()
  return [
    { value: 'cloud', icon: Cloud, label: t('server.choice.cloud') },
    { value: 'self', icon: Server, label: t('server.choice.selfHosted') },
  ]
}

function Caption({ children }: { children: string }) {
  const { colors } = useTheme()
  return (
    <Text style={{ marginTop: 8, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12.5, lineHeight: 18, color: colors.txSecondary }}>
      {children}
    </Text>
  )
}

// Where the account lives: Lyftr Cloud, or a server the person runs. Without a cloud address
// (every build today, and web) it is the address form alone. `locked` while a sign-in is being settled:
// the token that comes back belongs to the server it was asked of.
export function ServerChoice({ onChange, locked = false, settle }: { onChange?: () => void; locked?: boolean; settle?: Ref<SettleAddress> }) {
  const { t } = useTranslation()
  const options = useServerChoiceOptions()
  const cloudOffered = useServerStore((s) => s.cloudOffered)
  const choice = useServerStore((s) => s.choice)
  const urlStep = useServerStore(needsOwnServerUrl)
  const chooseCloud = useServerStore((s) => s.chooseCloud)
  const chooseSelfHosted = useServerStore((s) => s.chooseSelfHosted)

  if (!cloudOffered) return <ServerRow locked={locked} settle={settle} />

  const pick = (next: HostChoice) => {
    if (locked || next === choice) return
    onChange?.()
    if (next === 'cloud') void chooseCloud()
    else chooseSelfHosted()
  }

  return (
    <View style={{ marginTop: 12 }}>
      <IconTileGroup layout="tile" columns={2} label={t('server.choice.label')} options={options} value={choice} onChange={pick} />
      {choice === 'cloud' ? <Caption>{t('server.choice.cloudCaption')}</Caption> : null}
      {urlStep ? <Caption>{t('server.choice.selfHostedCaption')}</Caption> : null}
      {choice === 'self' ? <ServerRow locked={locked} settle={settle} /> : null}
    </View>
  )
}
