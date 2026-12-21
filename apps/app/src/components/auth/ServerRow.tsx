import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { needsOwnServerUrl, useTranslation, uiMessage } from '@lyftr/shared'
import { useServerStore } from '../../lib/lyftr'
import { useServerUrlForm } from '../../lib/useServerUrlForm'
import { useTheme } from '../../theme/useTheme'
import { Button } from '../ui/Button'
import { AlertTriangle, ChevronDown, Server } from '../ui/icons'
import { PRESS } from '../ui/interaction'

const FONT = {
  body: 'PlusJakartaSans_600SemiBold',
  btn: 'PlusJakartaSans_800ExtraBold',
}

// `headerless` renders only the URL field, its result, the insecure warning and the save button:
// the caller owns the disclosure that reveals it. With the cloud offered and no own server saved
// it is always headerless (the URL step), and the button reads Connect.
export function ServerRow({ headerless = false }: { headerless?: boolean }) {
  const { t } = useTranslation()
  const { colors, brand, accent } = useTheme()
  const urlStep = useServerStore(needsOwnServerUrl)
  const { url, setUrl, result, testing, save, insecure, savedUrl } = useServerUrlForm()
  const [open, setOpen] = useState(false)
  const bare = headerless || urlStep
  const shown = open || bare

  const saveAndShow = () => {
    setOpen(true)
    void save()
  }

  return (
    <View style={{ marginTop: 12 }}>
      {bare ? null : (
        <Pressable
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className={`bg-surface-raised ${PRESS.row}`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 12,
            minHeight: 44,
            paddingVertical: 12,
            paddingHorizontal: 15,
          }}
        >
          <Server size={16} color={colors.txMuted} strokeWidth={2} />
          <Text style={{ flex: 1, fontFamily: FONT.body, fontSize: 13, color: colors.txPrimary }}>{t('server.settingsTitle')}</Text>
          {/* Stays visible while the row is collapsed — the risk outlives the moment of entry. */}
          {insecure ? <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} /> : null}
          <Text style={{ fontFamily: FONT.body, fontSize: 12, color: insecure ? brand.warning : colors.txSecondary }}>
            {savedUrl ? savedUrl.replace(/^https?:\/\//, '') : t('server.defaultShort')}
          </Text>
          <ChevronDown size={14} color={colors.txMuted} strokeWidth={2.4} />
        </Pressable>
      )}
      {shown ? (
        <View style={{ marginTop: bare ? 0 : 8, gap: 8 }}>
          <TextInput
            value={url}
            onChangeText={setUrl}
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
            <Button size="pill" title={t('server.choice.connect')} loading={testing} onPress={saveAndShow} />
          ) : (
            <Pressable
              onPress={save}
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
      ) : null}
    </View>
  )
}
