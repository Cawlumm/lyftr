import { useTranslation } from '@lyftr/shared'
import { ChangeEmailForm } from '../../../src/components/account/ChangeForms'
import { useAuthStore } from '../../../src/lib/lyftr'

// Its own screen, laid out like password.tsx and matching web's /settings/email.
export default function ChangeEmailScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const changeEmail = useAuthStore((s) => s.changeEmail)
  return <ChangeEmailForm current={user?.email} change={changeEmail} fallback="/settings" backLabel={t('settings.account.backToSettings')} />
}
