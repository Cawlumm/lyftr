import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useNoConnection } from '../../lib/hostedAccount'
import { AuthScaffold } from '../AuthScaffold'
import { AuthError } from '../authui'
import { AppText, Button, FormPage } from '../ui'
import { ArrowRight } from '../ui/icons'
import { useAccountWays } from './useAccountForm'

interface Props {
  title: string
  subtitle: string
  onBack?: () => void
  error?: string | null
  hint?: string | null
  primary?: { label: string; busyLabel?: string; onPress: () => void; busy?: boolean; disabled?: boolean }
  /** Stands where the main button does. */
  instead?: ReactNode
  /** The providers' buttons, under the email's own button. */
  social?: ReactNode
  /** The other ways on, under the button. */
  ways?: ReactNode
  children?: ReactNode
}

const NONE = { label: '', onPress: () => {} }

// Under Welcome a form stands on the page every signed-out screen has, with the mascot; in Settings
// it is a form page like the others there.
export function AccountForm({ title, subtitle, onBack, error, hint, primary, instead, social, ways, children }: Props) {
  const { t } = useTranslation()
  const { inSettings } = useAccountWays()
  const { none: offline } = useNoConnection()
  const said = error ?? (offline ? t('account.offline') : null)
  if (inSettings) {
    return (
      <FormPage title={title} subtitle={subtitle} onBack={onBack} fallback="/settings" error={said} hint={hint} primary={primary ?? NONE} footer={primary ? undefined : instead ?? <View />}>
        {children}
        {social}
        {ways}
      </FormPage>
    )
  }
  return (
    <AuthScaffold heading={title} subtitle={subtitle} onBack={onBack}>
      <View className="mt-6 gap-4">
        {children}
      </View>
      {said ? <AuthError message={said} /> : hint ? <AppText variant="caption" color="secondary" className="mt-4">{hint}</AppText> : null}
      {primary ? <View className="mt-6">
        <Button size="pill" title={primary.label} loadingTitle={primary.busyLabel} loading={primary.busy} disabled={primary.disabled} onPress={primary.onPress} trailingIcon={ArrowRight} />
      </View> : instead ? <View className="mt-6">{instead}</View> : null}
      {social ? <View className="mt-5">{social}</View> : null}
      {ways ? <View className="mt-2 items-center">{ways}</View> : null}
    </AuthScaffold>
  )
}
