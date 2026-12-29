import { useTranslation } from '@lyftr/shared'
import { ChangePasswordForm } from '../../../src/components/account/ChangeForms'
import { client } from '../../../src/lib/lyftr'

// Its own screen rather than a panel inside Settings, matching web's /settings/password.
// Web needs the route so /.well-known/change-password has somewhere to redirect; mobile
// follows so the two platforms stay one flow, and so this becomes deep-linkable if app
// links are ever added.
export default function ChangePasswordScreen() {
  const { t } = useTranslation()
  return (
    <ChangePasswordForm
      change={(current, next) => client.userAPI.changePassword({ current_password: current, new_password: next })}
      fallback="/settings"
      backLabel={t('settings.account.backToSettings')}
    />
  )
}
