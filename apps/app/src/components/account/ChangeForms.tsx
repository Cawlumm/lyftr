import { useState } from 'react'
import { View } from 'react-native'
import { router, type Href } from 'expo-router'
import { useAsyncAction, useTranslation, differentRuleLabel, emailChanged, lengthRuleLabel, matchRuleLabel, newPasswordRules, onlyLetterCaseChanged } from '@lyftr/shared'
import { DoneState } from '../settings/DoneState'
import { SettingsPage } from '../settings/SettingsPage'
import { AppText, Button, FormField, FormPage, PasswordField, PasswordRule } from '../ui'
import { OBJECT_IMAGES } from '../ui/objects/images'

/** Where the page leads back to, and what the way back is called. */
type Where = { fallback: Href; backLabel: string }

// Each a page of its own, not a row that opens: it needs the current password, and it confirms with a page
// of its own because what changed is how the person signs in.

export function ChangePasswordForm({ change, fallback, backLabel }: Where & { change: (current: string, next: string) => Promise<unknown> }) {
  const { t } = useTranslation()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [done, setDone] = useState(false)

  const rules = newPasswordRules({ password: next, confirm, current })

  const back = () => (router.canGoBack() ? router.back() : router.navigate(fallback))

  const save = useAsyncAction(async () => {
    // The shared client persists the returned token pair, so this device stays signed
    // in while every other one is evicted.
    await change(current, next)
    setCurrent(''); setNext(''); setConfirm('')
    setDone(true)
  }, t('settings.account.password.changeFailed'))

  const submit = async () => {
    // The rules render under the fields as the user types and the button stays disabled
    // until they pass, so this is a backstop. The alert below is server failures only —
    // a wrong current password, or a change that landed elsewhere first.
    if (!rules.ready) return

    void save.run()
  }

  const backNav = { onPress: back, label: backLabel }

  // Success replaces the form rather than sitting above it. Three filled-looking boxes
  // under a success banner invite a second submit that could only fail — the current
  // password is no longer current.
  if (done) {
    return (
      <SettingsPage
        back={backNav}
        foot={<Button size="pill" title={backLabel} onPress={back} />}
      >
        <DoneState picture={OBJECT_IMAGES['calendar-check']!} title={t('settings.account.password.changedTitle')}>
          <AppText variant="body" color="secondary" className="text-center">{t('settings.account.password.changedBody')}</AppText>
        </DoneState>
      </SettingsPage>
    )
  }

  return (
    <FormPage
      title={t('settings.account.password.pageTitle')}
      subtitle={t('settings.account.password.pageSubtitle')}
      fallback={fallback}
      // A wrong current password, or a change that landed elsewhere first. The rules say the rest
      // under their fields, and the button waits for them.
      error={save.error}
      primary={{ label: t('settings.account.password.submit'), onPress: submit, busy: save.busy, disabled: !rules.ready }}
    >
      <PasswordField
        id="current-password"
        label={t('settings.account.password.current')}
        value={current}
        onChangeText={setCurrent}
        textContentType="password"
      />
      {/* newPassword lets the OS keychain offer to generate and save one, and stops
          it filing the new value under the old password's entry. */}
      <PasswordField id="new-password" label={t('settings.account.password.new')} value={next} onChangeText={setNext} textContentType="newPassword">
        <PasswordRule state={rules.length}>{lengthRuleLabel(next)}</PasswordRule>
        <PasswordRule state={rules.different}>{differentRuleLabel()}</PasswordRule>
      </PasswordField>
      <PasswordField id="confirm-password" label={t('settings.account.password.confirmNew')} value={confirm} onChangeText={setConfirm} textContentType="newPassword">
        <PasswordRule state={rules.match}>{matchRuleLabel(rules.match)}</PasswordRule>
      </PasswordField>
    </FormPage>
  )
}

export function ChangeEmailForm({ current: address, change, fallback, backLabel }: Where & { current: string | undefined; change: (email: string, password: string) => Promise<{ email: string }> }) {
  const { t } = useTranslation()

  const [email, setEmail] = useState('')
  const [current, setCurrent] = useState('')
  const [changedTo, setChangedTo] = useState<string | null>(null)
  const [caseOnly, setCaseOnly] = useState(false)

  const back = () => (router.canGoBack() ? router.back() : router.navigate(fallback))

  const save = useAsyncAction(async () => {
    const onlyCase = onlyLetterCaseChanged(email, address)
    const updated = await change(email, current)
    setCurrent('')
    setCaseOnly(onlyCase)
    setChangedTo(updated.email)
  }, t('settings.account.email.changeFailed'))

  const ready = emailChanged(email, address) && !!current

  const submit = () => {
    if (!ready) return
    void save.run()
  }

  const backNav = { onPress: back, label: backLabel }

  if (changedTo !== null) {
    return (
      <SettingsPage back={backNav} foot={<Button size="pill" title={backLabel} onPress={back} />}>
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
      subtitle={t('settings.account.email.pageSubtitle')}
      fallback={fallback}
      error={save.error}
      primary={{ label: t('settings.account.email.submit'), onPress: submit, busy: save.busy, disabled: !ready }}
    >
      <View className="gap-1">
        <AppText variant="caption" color="muted">{t('settings.account.email.current')}</AppText>
        <AppText variant="body">{address ?? '—'}</AppText>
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
