import { useImperativeHandle, type Ref } from 'react'
import { View } from 'react-native'
import { needsOwnServerUrl, useTranslation, uiMessage } from '@lyftr/shared'
import { useServerStore } from '../../lib/lyftr'
import { useServerUrlForm, type SettleAddress } from '../../lib/useServerUrlForm'
import { useTheme } from '../../theme/useTheme'
import { Button } from '../ui/Button'
import { AlertTriangle } from '../ui/icons'
import { Field } from '../ui/Field'
import { AppText } from '../ui/Typography'

// The server's address, what saving it found out, the plain-http warning and the save button.
// ServerDisclosure decides when it is seen. In the URL step (the cloud offered, no server of their own
// saved yet) the button reads Connect. `locked`: nothing in it can be changed.
// `settle` is for the form around it, which may be sent with an address typed and not saved.
export function ServerRow({ locked = false, settle }: { locked?: boolean; settle?: Ref<SettleAddress> }) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const urlStep = useServerStore(needsOwnServerUrl)
  const { url, setUrl, result, testing, save, settle: settleNow, insecure } = useServerUrlForm()
  useImperativeHandle(settle, () => settleNow)

  return (
    <View style={{ marginTop: 12, gap: 8 }}>
      <Field
        value={url}
        onChangeText={setUrl}
        editable={!locked}
        placeholder={t('settings.server.url.placeholder')}
        accessibilityLabel={t('settings.server.url.label')}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      {result ? (
        <AppText variant="caption" color={result.kind === 'connected' ? 'success' : 'error'}>
          {result.kind === 'invalid'
            ? t('server.status.invalidUrl')
            : result.kind === 'required'
              ? t('server.choice.urlRequired')
              : result.kind === 'connected'
                ? t('server.status.connectedTo', { name: result.name, version: result.version })
                : t('settings.server.savedWithWarning', { message: uiMessage(result.failure) })}
        </AppText>
      ) : null}
      {insecure ? (
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
          <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} style={{ marginTop: 1 }} />
          <AppText variant="caption" color="warning" className="flex-1">
            {t('server.insecureWarning')}
          </AppText>
        </View>
      ) : null}
      {urlStep ? (
        <Button size="pill" title={t('server.choice.connect')} loading={testing} disabled={locked} onPress={() => void save()} />
      ) : (
        <Button variant="secondary" title={t('settings.server.url.testAndSave')} loading={testing} disabled={locked} onPress={() => void save()} />
      )}
    </View>
  )
}
