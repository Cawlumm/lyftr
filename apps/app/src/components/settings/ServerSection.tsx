import { useState } from 'react'
import { View } from 'react-native'
import { ownServerUrl, uiMessage, useTranslation } from '@lyftr/shared'
import { AppText, Button, ConfirmSheet, Field, IconTileGroup, SettingsGroup, SettingsRow } from '../ui'
import { AlertTriangle, Cloud, Server } from '../ui/icons'
import { useServerChoiceOptions, type HostChoice } from '../auth/ServerChoice'
import { useAuthStore, useServerStore } from '../../lib/lyftr'
import { serverHost, useUploadCounts } from '../../lib/pendingUploads'
import { useServerUrlForm } from '../../lib/useServerUrlForm'
import { useTheme } from '../../theme/useTheme'
import { useOnPhone } from '../../lib/onPhone'
import { PhoneData } from './PhoneData'

// The server this app talks to. With a cloud offered it is also where the account lives:
// crossing between Lyftr Cloud and a server signs out first, so one operator's session is
// never sent to another's server.
/** `page`: on its own page, which names it, with the address ready to type: a change takes no tap
 *  more than it did when the field stood on Settings. */
export function ServerSection({ page = false }: { page?: boolean }) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const cloudOffered = useServerStore((s) => s.cloudOffered)
  const chooseCloud = useServerStore((s) => s.chooseCloud)
  const chooseSelfHosted = useServerStore((s) => s.chooseSelfHosted)
  const logout = useAuthStore((s) => s.logout)
  const demo = useServerStore((s) => s.demo)
  const options = useServerChoiceOptions()
  const { waiting, needsFix } = useUploadCounts()
  const form = useServerUrlForm()
  const [pending, setPending] = useState<HostChoice | null>(null)
  const [failed, setFailed] = useState(false)
  const current: HostChoice = useServerStore((s) => ownServerUrl(s)) ? 'self' : 'cloud'
  const onCloud = cloudOffered && current === 'cloud'

  const onPhone = useOnPhone()

  const backend = (
    <>
      <SettingsRow
        label={t('settings.server.backend.label')}
        right={
          <View className="max-w-[60%] flex-row items-center gap-2">
            {/* Amber, not green, whenever traffic leaves the device unencrypted (#79). */}
            {form.insecure
              ? <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} />
              : <View className="h-1.5 w-1.5 rounded-full bg-success-500" />}
            <AppText variant="body" color={form.insecure ? 'warning' : 'muted'} className="shrink text-right">
              {form.savedUrl || t('settings.server.backend.default')}
            </AppText>
          </View>
        }
      />
      <View className="border-t border-surface-border py-4">
        <Field
          label={t('settings.server.url.label')}
          value={form.url}
          onChangeText={form.setUrl}
          autoFocus={page}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder={t('settings.server.url.placeholder')}
        />
        {form.result ? (
          <AppText variant="caption" color="brand" className="mt-2">
            {form.result.kind === 'invalid' || form.result.kind === 'required'
              ? t('settings.server.url.invalid')
              : form.result.kind === 'connected'
                ? t('settings.server.connected', { name: form.result.name, version: form.result.version })
                : t('settings.server.savedWithWarning', { message: uiMessage(form.result.failure) })}
          </AppText>
        ) : null}
        {form.insecure ? (
          <View className="mt-2 flex-row items-start gap-1.5">
            <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} style={{ marginTop: 1 }} />
            <AppText variant="caption" color="warning" className="flex-1">
              {t('server.insecureWarning')}
            </AppText>
          </View>
        ) : null}
        <Button title={t('settings.server.url.testAndSave')} variant="secondary" onPress={form.save} loading={form.testing} className="mt-3" />
      </View>
    </>
  )

  // There is no server to show or change while the phone answers: only the way to one.
  if (onPhone) return <PhoneData />

  // The demo's address is not theirs to see or change: signing out is the way back.
  if (demo) {
    return (
      <SettingsGroup title={t('settings.demo.title')}>
        <View className="py-4">
          <AppText variant="body">{t('settings.demo.note')}</AppText>
        </View>
      </SettingsGroup>
    )
  }

  if (!cloudOffered) {
    return (
      <SettingsGroup title={page ? undefined : t('settings.server.title')} footnote={t('settings.server.footnote')}>
        {backend}
      </SettingsGroup>
    )
  }

  const toSelf = pending === 'self'
  const confirm = async () => {
    setFailed(false)
    try {
      await logout()
      if (toSelf) chooseSelfHosted()
      else await chooseCloud()
      setPending(null)
    } catch {
      // Still signed in, or signed out with the choice unchanged: either way say so here.
      setFailed(true)
    }
  }

  return (
    <>
      <SettingsGroup title={t('settings.hosting.title')}>
        <View className="py-4">
          <IconTileGroup
            layout="tile"
            columns={2}
            label={t('server.choice.label')}
            options={options}
            value={current}
            onChange={(next) => { if (next !== current) { setFailed(false); setPending(next) } }}
          />
          {onCloud ? <AppText variant="caption" color="muted" className="mt-3">{t('settings.hosting.cloudStatus')}</AppText> : null}
        </View>
        {onCloud ? null : <View className="border-t border-surface-border">{backend}</View>}
      </SettingsGroup>
      <ConfirmSheet
        open={pending !== null}
        icon={toSelf ? Server : Cloud}
        title={toSelf ? t('settings.hosting.toSelfTitle') : t('settings.hosting.toCloudTitle')}
        message={toSelf ? t('settings.hosting.toSelfMessage') : t('settings.hosting.toCloudMessage', { host: serverHost(form.savedUrl) })}
        confirmLabel={t('settings.hosting.confirm')}
        cancelLabel={t('common.cancel')}
        error={failed ? t('settings.hosting.failed') : undefined}
        onConfirm={() => { void confirm() }}
        onCancel={() => { setPending(null); setFailed(false) }}
      >
        {waiting + needsFix > 0 ? (
          <AppText variant="body" color="muted" className="text-center">
            {waiting > 0 ? t('outbox.signOutMessage', { count: waiting }) : t('outbox.signOutFixMessage', { count: needsFix })}
          </AppText>
        ) : null}
      </ConfirmSheet>
    </>
  )
}
