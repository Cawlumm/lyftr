import { useTranslation } from '@lyftr/shared'
import { ChangePasswordForm } from '../../../../src/components/account/ChangeForms'
import { phoneAccount } from '../../../../src/lib/phoneAccount'

export default function ChangeAccountPassword() {
  const { t } = useTranslation()
  return (
    <ChangePasswordForm
      change={(current, next) => phoneAccount!.setPassword(next, { current_password: current })}
      fallback="/settings/account"
      backLabel={t('common.back')}
    />
  )
}
