import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { needsOwnServerUrl, useTranslation, uiMessage } from '@lyftr/shared'
import { useServerStore } from '../../lib/lyftr'
import { useServerUrlForm } from '../../lib/useServerUrlForm'
import { useTheme } from '../../theme/useTheme'
import { Button } from '../ui/Button'
import { AlertTriangle } from '../ui/icons'
import { PRESS } from '../ui/interaction'

const FONT = {
  body: 'PlusJakartaSans_600SemiBold',
  btn: 'PlusJakartaSans_800ExtraBold',
}

// The server's address, what saving it found out, the plain-http warning and the save button.
// ServerDisclosure decides when it is seen. In the URL step (the cloud offered, no server of their own
// saved yet) the button reads Connect. `locked`: nothing in it can be changed.
export function ServerRow({ locked = false }: { locked?: boolean }) {
  const { t } = useTranslation()
  const { colors, brand, accent } = useTheme()
  const urlStep = useServerStore(needsOwnServerUrl)
  const { url, setUrl, result, testing, save, insecure } = useServerUrlForm()

  return (
    <View style={{ marginTop: 12, gap: 8 }}>
      <TextInput
        value={url}
        onChangeText={setUrl}
        editable={!locked}
        placeholder={t('settings.server.url.placeholder')}
        accessibilityLabel={t('settings.server.url.label')}
        placeholderTextColor={colors.txMuted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={{
          height: 48,
          borderRadius: 12,
          paddingHorizontal: 15,
          backgroundColor: colors.overlay,
          borderWidth: 1.5,
          borderColor: colors.border,
          color: colors.txPrimary,
          fontFamily: FONT.body,
          fontSize: 14,
        }}
      />
      {result ? (
        <Text style={{ fontFamily: FONT.body, fontSize: 12, color: result.kind === 'connected' ? brand.success : brand.error }}>
          {result.kind === 'invalid'
            ? t('server.status.invalidUrl')
            : result.kind === 'required'
              ? t('server.choice.urlRequired')
              : result.kind === 'connected'
                ? t('server.status.connectedTo', { name: result.name, version: result.version })
                : t('settings.server.savedWithWarning', { message: uiMessage(result.failure) })}
        </Text>
      ) : null}
      {insecure ? (
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
          <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontFamily: FONT.body, fontSize: 12, color: brand.warning }}>
            {t('server.insecureWarning')}
          </Text>
        </View>
      ) : null}
      {urlStep ? (
        <Button size="pill" title={t('server.choice.connect')} loading={testing} disabled={locked} onPress={() => void save()} />
      ) : (
        <Pressable
          onPress={() => void save()}
          disabled={locked}
          accessibilityRole="button"
          className={PRESS.control}
          style={{
            height: 44,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.raised,
            borderWidth: 1.5,
            borderColor: colors.border,
          }}
        >
          {testing ? (
            <ActivityIndicator color={accent} />
          ) : (
            <Text style={{ fontFamily: FONT.btn, fontSize: 14, color: colors.txSecondary }}>{t('settings.server.url.testAndSave')}</Text>
          )}
        </Pressable>
      )}
    </View>
  )
}
