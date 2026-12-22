import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction, useTranslation, emailChanged, onlyLetterCaseChanged } from '@lyftr/shared'
import { AppText, Button, FormField, FormPage, PasswordField } from '../../../src/components/ui'
import { OBJECT_IMAGES } from '../../../src/components/ui/objects/images'
import { DoneState } from '../../../src/components/settings/DoneState'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'
import { useAuthStore } from '../../../src/lib/lyftr'

// Its own screen, laid out like password.tsx and matching web's /settings/email. It needs
// the current password, so it cannot be an inline row like the name, and it confirms with a
// page of its own rather than popping back because the sign-in identifier changed: a consequence the
// person has to be told about.
export default function ChangeEmailScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const changeEmail = useAuthStore((s) => s.changeEmail)

  const [email, setEmail] = useState('')
  const [current, setCurrent] = useState('')
  const [changedTo, setChangedTo] = useState<string | null>(null)
  const [caseOnly, setCaseOnly] = useState(false)

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/settings'))

  const save = useAsyncAction(async () => {
    const onlyCase = onlyLetterCaseChanged(email, user?.email)
    const updated = await changeEmail(email, current)
    setCurrent('')
    setCaseOnly(onlyCase)
    setChangedTo(updated.email)
  }, t('settings.account.email.changeFailed'))

  const ready = emailChanged(email, user?.email) && !!current

  const submit = () => {
    if (!ready) return
    void save.run()
  }

  const backNav = { onPress: back, label: t('settings.account.backToSettings') }

  if (changedTo !== null) {
    return (
      <SettingsPage back={backNav} foot={<Button size="pill" title={t('settings.account.backToSettings')} onPress={back} />}>
        <DoneState picture={OBJECT_IMAGES['calendar-check']!} title={t('settings.account.email.changedTitle')}>
          <AppText variant="body" color="secondary" className="text-center">
            {t('settings.account.email.signInWithPlain', { email: changedTo })}{' '}
            {caseOnly ? t('settings.account.email.caseOnly') : t('settings.account.email.signedOutElsewhere')}
          </AppText>
        </DoneState>
      </SettingsPage>
    )
  }

  return (
    <FormPage
      title={t('settings.account.email.pageTitle')}
      subtitle={<AppText variant="caption" color="muted" className="mt-0.5">{t('settings.account.email.pageSubtitle')}</AppText>}
      fallback="/settings"
      error={save.error}
      primary={{ label: t('settings.account.email.submit'), onPress: submit, busy: save.busy, disabled: !ready }}
    >
      <View className="gap-1">
        <AppText variant="caption" color="muted">{t('settings.account.email.current')}</AppText>
        <AppText variant="body">{user?.email ?? '—'}</AppText>
      </View>
      <FormField
        id="new-email"
        label={t('settings.account.email.new')}
        required
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        autoFocus
      />
      <PasswordField id="current-password" label={t('settings.account.password.current')} value={current} onChangeText={setCurrent} textContentType="password" />
    </FormPage>
  )
}
