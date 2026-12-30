import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  RESTORE_MAX_BYTES, accountRestore, formatNumber, refusalsByReason, restoreErrorMessage, restoreFileTooLarge, restoredKinds,
  useTranslation, type RestoreCount, type RestoreRefusal, type RestoreResult,
} from '@lyftr/shared'
import { Alert, AppText, Button, SettingsGroup, SettingsRow } from '../ui'
import { client, useServerInfo, useSettingsStore } from '../../lib/lyftr'
import type { PickedFile } from '../../lib/importFile'
import { pickImportFile } from '../../lib/pickImportFile'
import { IndeterminateBar } from './ImportRunning'

const JSON_EXPORT = { accept: '.json,application/json', maxBytes: RESTORE_MAX_BYTES, tooLarge: restoreFileTooLarge }
const NAMES_SHOWN = 5

// Putting a JSON export back: pick the file, read what will happen, then send it. Nothing on a
// server that does not advertise it.
export function RestoreSection() {
  const { t } = useTranslation()
  const supported = accountRestore(useServerInfo())
  const [file, setFile] = useState<PickedFile | null>(null)
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const [result, setResult] = useState<RestoreResult | null>(null)
  // A second tap arrives before `running` reaches the button.
  const locked = useRef(false)
  useEffect(() => () => file?.dispose(), [file])

  const once = async (act: () => Promise<void>) => {
    if (locked.current) return
    locked.current = true
    setFailure(null)
    try {
      await act()
    } catch (cause) {
      setFailure({ cause })
    } finally {
      locked.current = false
      setRunning(false)
    }
  }

  const choose = () => once(async () => {
    const picked = await pickImportFile(JSON_EXPORT)
    if (picked) setFile(picked)
  })

  const send = () => once(async () => {
    if (!file) return
    setRunning(true)
    const done = await client.restoreAPI.run(await file.body())
    if (done.settings === 'applied') void useSettingsStore.getState().changeServer()
    setResult(done)
    setFile(null)
  })

  if (!supported) return null

  const error = failure ? <Alert variant="error" size="compact">{restoreErrorMessage(failure.cause, t)}</Alert> : null

  if (result) {
    return (
      <SettingsGroup title={t('settings.data.restore.title')}>
        <View className="gap-4 pt-2">
          <RestoreOutcome result={result} />
          <Button variant="secondary" title={t('settings.data.restore.done')} onPress={() => setResult(null)} />
        </View>
      </SettingsGroup>
    )
  }

  if (file) {
    return (
      <SettingsGroup title={t('settings.data.restore.title')}>
        <View className="gap-4 pt-2">
          <View className="gap-1">
            <AppText variant="bodySemibold" numberOfLines={2}>{file.name}</AppText>
            <AppText variant="body" color="secondary">{t(running ? 'settings.data.restore.wait' : 'settings.data.restore.what')}</AppText>
          </View>
          {running ? <IndeterminateBar /> : null}
          {error}
          <Button title={t('settings.data.restore.run')} loading={running} loadingTitle={t('settings.data.restore.running')} onPress={() => { void send() }} />
          {running ? null : <Button variant="secondary" title={t('settings.data.restore.another')} onPress={() => { void choose() }} />}
        </View>
      </SettingsGroup>
    )
  }

  return (
    <View className="gap-3">
      <SettingsGroup title={t('settings.data.restore.title')}>
        <SettingsRow label={t('settings.data.restore.choose')} description={t('settings.data.restore.chooseHint')} chevron onPress={() => { void choose() }} />
      </SettingsGroup>
      {error}
    </View>
  )
}

function RestoreOutcome({ result }: { result: RestoreResult }) {
  const { t } = useTranslation()
  const kinds = restoredKinds(result)
  const added = kinds.some(({ count }) => count.added > 0)
  const refused = refusalsByReason(result)

  const became = (count: RestoreCount) =>
    (['added', 'unchanged', 'deleted', 'refused', 'zeroed'] as const)
      .filter((what) => count[what] > 0)
      .map((what) => t(`settings.data.restore.counts.${what}`, { n: formatNumber(count[what]) }))
      .join(' · ')

  const reasonText = (reason: string) => {
    switch (reason) {
      case 'duplicate_id': return t('errors.api.codes.RESTORE_DUPLICATE_ID')
      case 'too_large':
      case 'unknown_exercise':
      case 'day_taken':
      case 'name_taken':
      case 'custom_exercise_limit': return t(`settings.data.restore.reasons.${reason}`)
      default: return t('settings.data.restore.reasons.invalid')
    }
  }
  const nameOf = (row: RestoreRefusal) => {
    const kind = kinds.find((k) => k.kind === row.kind)?.kind
    return row.name || (kind ? t(`settings.data.restore.kinds.${kind}`) : '')
  }
  const names = (rows: RestoreRefusal[]) => {
    const shown = rows.slice(0, NAMES_SHOWN).map(nameOf).filter(Boolean).join(', ')
    return rows.length > NAMES_SHOWN ? t('settings.data.restore.more', { names: shown, n: formatNumber(rows.length - NAMES_SHOWN) }) : shown
  }

  return (
    <View className="gap-4">
      <Alert variant={added ? 'success' : 'info'} size="compact">
        {t(added ? 'settings.data.restore.finished' : 'settings.data.restore.nothingNew')}
        {result.settings === 'applied' ? ` ${t('settings.data.restore.settings')}` : ''}
      </Alert>
      <View>
        {kinds.map(({ kind, count }, i) => (
          <SettingsRow key={kind} label={t(`settings.data.restore.kinds.${kind}`)} description={became(count)} divider={i > 0} />
        ))}
      </View>
      {refused.length > 0 ? (
        <View className="gap-2">
          <AppText variant="bodySemibold">{t('settings.data.restore.leftOut')}</AppText>
          {refused.map(({ reason, rows }) => (
            <View key={reason}>
              <AppText variant="body">{reasonText(reason)}</AppText>
              <AppText variant="caption" color="muted">{names(rows)}</AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}
