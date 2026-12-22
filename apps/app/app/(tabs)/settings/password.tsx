import { useState } from 'react'
import { router } from 'expo-router'
import { useAsyncAction, useTranslation, differentRuleLabel, lengthRuleLabel, matchRuleLabel, newPasswordRules } from '@lyftr/shared'
import { AppText, Button, FormPage, PasswordField, PasswordRule } from '../../../src/components/ui'
import { OBJECT_IMAGES } from '../../../src/components/ui/objects/images'
import { DoneState } from '../../../src/components/settings/DoneState'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'
import { client } from '../../../src/lib/lyftr'

// Its own screen rather than a panel inside Settings, matching web's /settings/password.
// Web needs the route so /.well-known/change-password has somewhere to redirect; mobile
// follows so the two platforms stay one flow, and so this becomes deep-linkable if app
// links are ever added.

export default function ChangePasswordScreen() {
  const { t } = useTranslation()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [done, setDone] = useState(false)

  const rules = newPasswordRules({ password: next, confirm, current })

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/settings'))

  const save = useAsyncAction(async () => {
    // The shared client persists the returned token pair, so this device stays signed
    // in while every other one is evicted.
    await client.userAPI.changePassword({ current_password: current, new_password: next })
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

  const backNav = { onPress: back, label: t('settings.account.backToSettings') }

  // Success replaces the form rather than sitting above it. Three filled-looking boxes
  // under a success banner invite a second submit that could only fail — the current
  // password is no longer current.
  if (done) {
    return (
      <SettingsPage
        back={backNav}
        foot={<Button size="pill" title={t('settings.account.backToSettings')} onPress={back} />}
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
      subtitle={<AppText variant="caption" color="muted" className="mt-0.5">{t('settings.account.password.pageSubtitle')}</AppText>}
      fallback="/settings"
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
