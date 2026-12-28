import { useTranslation } from '@lyftr/shared'
import { ChangeEmailForm } from '../../../../src/components/account/ChangeForms'
import { phoneAccount } from '../../../../src/lib/phoneAccount'

export default function ChangeAccountEmail() {
  const { t } = useTranslation()
  const email = phoneAccount!.use((s) => s.email) ?? undefined
  return <ChangeEmailForm current={email} change={phoneAccount!.changeEmail} fallback="/settings/account" backLabel={t('common.back')} />
}
