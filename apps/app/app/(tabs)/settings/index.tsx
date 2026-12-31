import { useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction,
  useTranslation,
  languageChoiceLabel,
  memberSince,
  yearReview,
  dataImport,
  uiMessage,
  formatNumber,
  distanceUnitFromSettings,
  recapYearFor,
  todayStr,
  type UiMessage,
} from '@lyftr/shared'
import {
  AppText,
  NamePlate,
  Button,
  ConfirmSheet,
  ErrorState,
  Muted,
  PasswordField,
  PageHeader,
  Screen, scrollBleed,
  SegmentedControl,
  SettingsGroup,
  SettingsRow,
  Toast,
  Toggle,
  TOUCH_MIN,
  interactive,
  type ToastVariant,
} from '../../../src/components/ui'
import { TargetsSheet } from '../../../src/components/food/TargetsSheet'
import { client, useAuthStore, useDisplayName, useLanguageStore, useServerInfo, useServerStore, useThemeStore, useSettingsStore, useLogOutbox, useWorkoutOutbox, useWorkoutSession, editQueues } from '../../../src/lib/lyftr'
import { serverHost } from '../../../src/lib/pendingUploads'
import { useSignOut } from '../../../src/components/shell/useSignOut'
import { ServerSection } from '../../../src/components/settings/ServerSection'
import { useFirstDay } from '../../../src/components/settings/useFirstDay'
import { LockScreenTimerRow } from '../../../src/components/settings/LockScreenTimerRow'
import { RestAlertRow } from '../../../src/components/settings/RestAlertRow'
import { LanguageSheet } from '../../../src/components/settings/LanguageSheet'
import { DeveloperSettings } from '../../../src/components/settings/developerSettings'
import { ExerciseCacheAdmin } from '../../../src/components/settings/ExerciseCacheAdmin'
import { useTheme } from '../../../src/theme/useTheme'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { PRIVACY_URL } from '../../../src/lib/siteLinks'
import { InlineRow, LookPicker, RestChips } from '../../../src/components/settings/SettingsParts'
import { appVersion } from '../../../src/lib/appVersion'
import { Trash2 } from '../../../src/components/ui/icons'
import { useOnPhone } from '../../../src/lib/onPhone'
import { useChosenTargets } from '../../../src/components/food/useTargets'
import { PhoneData, useAccount } from '../../../src/components/settings/PhoneData'

// Which toast is up, not its words: the title and the failure sentence are made at render, so a
// toast on screen follows a live language switch.
type ToastState =
  | { kind: 'changeUnit' }
  | { kind: 'changeDistanceUnit' }
  | { kind: 'unit'; was: 'lbs' | 'kg'; now: 'lbs' | 'kg' }
  | { kind: 'distanceUnit'; was: 'km' | 'mi'; now: 'km' | 'mi' }
  | { kind: 'refused'; cause: unknown }

export default function SettingsScreen() {
  const barInset = useTabBarInset()
  // Beside the web sidebar Settings is opened from any page, so a back link labelled Home
  // was wrong as often as not, and no other top-level page carries one.
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const showBack = !wide
  const column = wide ? 'min-w-0 flex-1 gap-6' : 'gap-6'
  const { t } = useTranslation()
  // No account and no server: no email, password or sign-out, and a group for the data itself.
  const onPhone = useOnPhone()
  const targets = useChosenTargets()
  const account = useAccount()
  const preference = useLanguageStore((s) => s.preference)
  const setPreference = useLanguageStore((s) => s.setPreference)
  const [languageOpen, setLanguageOpen] = useState(false)
  const user = useAuthStore((s) => s.user)
  const name = useDisplayName()
  const logout = useAuthStore((s) => s.logout)
  const signOut = useSignOut()
  const serverInfo = useServerInfo()

  const settings = useSettingsStore((s) => s.settings)
  const loaded = useSettingsStore((s) => s.loaded)
  // True when `loaded` is standing on defaults because the read failed. Only the
  // server-backed block is gated on it: theme, layout, rest timer and the backend URL
  // are device-side, and the URL row is the very control someone needs WHEN the
  // server cannot be reached.
  const settingsLoadFailed = useSettingsStore((s) => s.loadFailed)
  const assumedUnit = useSettingsStore((s) => s.assumedUnit)
  const assumeUnit = useSettingsStore((s) => s.assumeUnit)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const updateSettings = useSettingsStore((s) => s.update)
  const setRestEnabled = useSettingsStore((s) => s.setRestEnabled)
  const setRestSeconds = useSettingsStore((s) => s.setRestSeconds)

  const { colors, accent } = useTheme()
  const look = useThemeStore((s) => s.choice)
  const setLook = useThemeStore((s) => s.setMode)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const cloudOffered = useServerStore((s) => s.cloudOffered)
  const demo = useServerStore((s) => s.demo)

  const [toast, setToast] = useState<ToastState | null>(null)

  const [targetsOpen, setTargetsOpen] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // One field, one request. The store has already put a refused one back; this says why.
  const save = (patch: Parameters<typeof updateSettings>[0]) => {
    setToast(null)
    updateSettings(patch).catch((cause) => setToast({ kind: 'refused', cause }))
  }

  // The account's unit, or, while no read has given it, the answer standing in for it.
  const unitRow = (value: 'lbs' | 'kg', onChange: (unit: 'lbs' | 'kg') => void) => (
    <InlineRow label={t('settings.training.weightsIn')}>
      <SegmentedControl
        value={value}
        onChange={onChange}
        options={[
          { value: 'lbs', label: 'lb' },
          { value: 'kg', label: 'kg' },
        ]}
      />
    </InlineRow>
  )

  const restEnabled = settings.rest_enabled ?? true
  const restCur = settings.rest_seconds_default ?? 90

  // The unit toggle used to call updateSettings() bare, so a failed PUT was a floating
  // rejection: nothing told the user, and the app kept showing the unit the server had
  // refused until the next launch quietly flipped it back. The store rolls the value
  // back now; this is what says why.
  const changeUnit = useAsyncAction(async (unit: 'lbs' | 'kg') => {
    const was = settings.weight_unit
    await updateSettings({ weight_unit: unit })
    setToast({ kind: 'unit', was, now: unit })
  }, t('settings.targets.weightUnit.changeFailedShort'))

  const changeDistanceUnit = useAsyncAction(async (unit: 'km' | 'mi') => {
    const was = distanceUnitFromSettings(settings)
    await updateSettings({ distance_unit: unit })
    setToast({ kind: 'distanceUnit', was: was === 'km' ? 'km' : 'mi', now: unit })
  }, t('settings.targets.distanceUnit.changeFailedShort'))

  const deleteAccount = useAsyncAction(async () => {
    await client.userAPI.deleteAccount(deletePassword)
    // Their queued workouts, weigh-ins and food go with the account; they could never upload again.
    if (user) {
      const owner = { user_id: user.id, server_url: serverUrl }
      await useWorkoutOutbox.getState().removeForUser(owner).catch(() => {})
      await useLogOutbox.getState().removeForUser(owner).catch(() => {})
      await useSettingsStore.getState().dropOnboarding()
      await editQueues.removeForUser(owner)
    }
    // Their workout in progress is theirs alone and can never be finished now.
    useWorkoutSession.getState().cancelSession()
    // logout flips isAuthenticated; the root layout's Stack.Protected guard then makes
    // (tabs) unreachable and expo-router moves the user to sign-in. Nothing routes by hand.
    await logout()
  }, t('settings.deleteAccount.failed'))

  // These two report through the toast rather than an inline alert, so the message is
  // read off the hook when it changes. It used to be `err?.message`, which for an axios
  // error is the string "Request failed with status code 400" - true, and useless.
  useEffect(() => {
    if (changeUnit.failureKey) setToast({ kind: 'changeUnit' })
  }, [changeUnit.failureKey])

  useEffect(() => {
    if (changeDistanceUnit.failureKey) setToast({ kind: 'changeDistanceUnit' })
  }, [changeDistanceUnit.failureKey])

  const toastView: { variant: ToastVariant; title: string; description?: string; action?: { label: string; onPress: () => void } } | null =
    !toast ? null
    : toast.kind === 'changeUnit' ? { variant: 'error', title: t('settings.targets.weightUnit.changeFailedTitle'), description: changeUnit.error }
    : toast.kind === 'changeDistanceUnit' ? { variant: 'error', title: t('settings.targets.distanceUnit.changeFailedTitle'), description: changeDistanceUnit.error }
    : toast.kind === 'refused' ? { variant: 'error', title: t('settings.saveFailed'), description: uiMessage({ key: 'settings.saveFailedHint', cause: toast.cause } as UiMessage) }
    : toast.kind === 'distanceUnit' ? { variant: 'success', title: t('settings.training.distanceUnitChanged', { unit: toast.now }), action: { label: t('common.undo'), onPress: () => { void changeDistanceUnit.run(toast.was) } } }
    : { variant: 'success', title: t('settings.training.unitChanged', { unit: toast.now }), action: { label: t('common.undo'), onPress: () => { void changeUnit.run(toast.was) } } }

  const unitShown = assumedUnit && (!loaded || settingsLoadFailed) ? assumedUnit : settings.weight_unit
  const ready = loaded && !settingsLoadFailed
  const firstDay = useFirstDay(user?.created_at)
  const host = serverUrl ? serverHost(serverUrl) : t('settings.server.backend.default')
  const year = yearReview(serverInfo) ? recapYearFor(todayStr()).year : null

  // Shows what the greeting will actually say, so the fallback is visible without opening
  // anything: the email's local part until a name is set.
  const nameRow = <SettingsRow label={t('settings.account.name.label')} value={onPhone && !settings.display_name ? t('settings.phone.noName') : name} chevron href="/settings/name" onPress={() => router.push('/settings/name')} />

  return (
    <Screen maxWidth={wide ? 'wide' : 'medium'}>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: barInset }}>
        <View className={`gap-6 pb-4 ${showBack ? '' : 'pt-4'}`}>
          {/* Back — Settings is reached from the gear on Home (no footer tab). */}
          {showBack ? <PageHeader back={{ onPress: () => (router.canGoBack() ? router.back() : router.navigate('/')), label: t('common.goBack') }} /> : null}

          {/* Two columns on a wide window: who you are and how you train; then everything else. */}
          <View className={wide ? 'flex-row items-start gap-14' : 'gap-6'}>
          <View className={column}>
          <View>
            <View className="flex-row items-center gap-3.5 pb-2">
              {/* With no name the stand-in word would give the plate its letter: the app's own stands there. */}
              <NamePlate name={onPhone && !settings.display_name ? t('auth.welcome.logoLabel') : name} size={64} />
              <View className="min-w-0 flex-1">
                <AppText variant="title" numberOfLines={2}>{t('settings.title')}</AppText>
                {onPhone && account ? null : <Muted>{t(onPhone ? 'settings.phone.since' : 'settings.account.since', { when: memberSince(firstDay ? `${firstDay}T12:00:00Z` : user?.created_at) })}</Muted>}
              </View>
            </View>
          </View>

          {onPhone ? <PhoneData title={t('settings.account.title')}>{nameRow}</PhoneData> : (
            <SettingsGroup title={t('settings.account.title')}>
              {nameRow}
              <SettingsRow label={t('settings.account.email.label')} value={user?.email ?? '—'} divider chevron href="/settings/email" onPress={() => router.push('/settings/email')} />
              <SettingsRow label={t('settings.account.password.label')} description={t('settings.account.password.description')} divider chevron href="/settings/password" onPress={() => router.push('/settings/password')} />
              {year ? (
                <SettingsRow label={t('yearReview.settingsRow')} value={String(year)} divider chevron href="/year-review" onPress={() => router.push('/year-review')} />
              ) : null}
              {dataImport(serverInfo) ? (
                <SettingsRow label={t('settings.data.import.bring.title')} divider chevron href="/settings/bring" onPress={() => router.push('/settings/bring')} />
              ) : null}
              <SettingsRow label={t('settings.data.export.takeOut')} divider chevron href="/settings/data" onPress={() => router.push('/settings/data')} />
            </SettingsGroup>
          )}

          {/* With a cloud offered, moving between it and an own server stays on this page: one tap
              and one confirm. Without it the server is a line that opens its own page. */}
          {onPhone ? null : cloudOffered || demo ? <ServerSection /> : (
            <SettingsGroup title={t('settings.server.title')}>
              <SettingsRow
                label={host}
                value={serverUrl.startsWith('http://') ? t('settings.server.unencrypted') : serverInfo ? t('settings.server.live') : undefined}
                chevron
                href="/settings/server"
                onPress={() => router.push('/settings/server')}
              />
            </SettingsGroup>
          )}

          <SettingsGroup title={t('settings.training.title')}>
            {/* The account's unit, or the answer standing in for it. A read that failed with no
                answer offers none: it would be a guess. */}
            {assumedUnit && !ready ? unitRow(assumedUnit, assumeUnit)
              : ready ? unitRow(settings.weight_unit, (u) => { void changeUnit.run(u) })
                : null}
            {ready ? (
              <InlineRow label={t('settings.training.distancesIn')} divider>
                <SegmentedControl
                  value={distanceUnitFromSettings(settings) === 'km' ? 'km' : 'mi'}
                  onChange={(u) => { void changeDistanceUnit.run(u) }}
                  options={[
                    { value: 'km', label: 'km' },
                    { value: 'mi', label: 'mi' },
                  ]}
                />
              </InlineRow>
            ) : null}
            <SettingsRow
              label={t('settings.workout.restTimer.label')}
              description={t('settings.workout.restTimer.description')}
              divider={ready || !!assumedUnit}
              right={<Toggle value={restEnabled} onValueChange={setRestEnabled} accessibilityLabel={t('settings.workout.restTimer.label')} />}
            />
            {restEnabled ? <RestChips value={restCur} onChange={setRestSeconds} /> : null}
            <RestAlertRow />
            <LockScreenTimerRow />
            <SettingsRow
              label={t('settings.plates.title')}
              divider
              chevron
              href="/settings/plates"
              onPress={() => router.push('/settings/plates')}
            />
          </SettingsGroup>

          </View>
          <View className={column}>
          {/* Food. Targets are withheld rather than filled with defaults: the store falls back to
              2000/150/250/65 so the rest of the app keeps working, and Save would PUT those
              straight over the user's real targets. */}
          <SettingsGroup title={t('settings.food.title')}>
            <SettingsRow
              label={t('settings.food.track')}
              description={settings.food_hidden ? t('settings.food.hidden') : undefined}
              right={<Toggle value={!settings.food_hidden} onValueChange={(on) => save({ food_hidden: !on })} accessibilityLabel={t('settings.food.track')} />}
            />
            {!loaded && !settingsLoadFailed ? (
              <View className="items-center py-8"><ActivityIndicator color={accent} /></View>
            ) : settingsLoadFailed ? (
              <ErrorState
                size="section"
                title={t('settings.targets.loadFailed')}
                message={t('settings.targets.loadFailedHint')}
                onRetry={() => { void fetchSettings() }}
              />
            ) : settings.food_hidden ? null : (
              <SettingsRow
                label={t('settings.food.targets')}
                value={targets.calorie_target == null ? t('settings.food.noTarget')
                  : `${formatNumber(targets.calorie_target, { decimals: 0, grouped: true })} ${t('food.add.kcalUnit')}`}
                divider
                chevron
                onPress={() => setTargetsOpen(true)}
              />
            )}
          </SettingsGroup>

          {/* Weight. Off hides the body-weight line on Home and the Body weight part of Progress;
              nothing is deleted. */}
          <SettingsGroup title={t('settings.weight.title')}>
            <SettingsRow
              label={t('settings.weight.track')}
              description={settings.weight_hidden ? t('settings.weight.hidden') : undefined}
              right={<Toggle value={!settings.weight_hidden} onValueChange={(on) => save({ weight_hidden: !on })} accessibilityLabel={t('settings.weight.track')} />}
            />
          </SettingsGroup>

          <SettingsGroup title={t('settings.look.title')}>
            <LookPicker value={look} onChange={(v) => { void setLook(v) }} />
            <SettingsRow label={t('settings.language.label')} value={languageChoiceLabel(preference)} chevron onPress={() => setLanguageOpen(true)} />
            <SettingsRow
              label={t('settings.workout.lessMotion.label')}
              description={t('settings.workout.lessMotion.description')}
              divider
              right={<Toggle value={!!settings.less_motion} onValueChange={(on) => save({ less_motion: on })} accessibilityLabel={t('settings.workout.lessMotion.label')} />}
            />
          </SettingsGroup>

          {user?.is_admin ? <ExerciseCacheAdmin /> : null}

          {DeveloperSettings ? <DeveloperSettings /> : null}

          <SettingsGroup title={t('settings.about.title')}>
            {/* The page's words are the phone's: the web has none of them. */}
            {onPhone ? <SettingsRow label={t('onboarding.plan.howItWorks')} chevron href="/how-it-works" onPress={() => router.push('/how-it-works')} /> : null}
            <SettingsRow
              label={t('settings.privacy.label')}
              divider={onPhone}
              href={PRIVACY_URL}
              onPress={() => { Linking.openURL(PRIVACY_URL).catch(() => {}) }}
              chevron
            />
            <SettingsRow label={t('settings.credits.title')} divider chevron href="/settings/credits" onPress={() => router.push('/settings/credits')} />
            <SettingsRow label="Lyftr" value={appVersion(serverInfo?.version) ?? t('settings.about.devVersion')} divider />
          </SettingsGroup>

          {onPhone ? null : (
            <View className="items-center gap-2">
              <Button title={t('settings.signOut.label')} variant="secondary" onPress={signOut.request} className="self-stretch" />
              <Pressable
                accessibilityRole="button"
                onPress={() => { deleteAccount.reset(); setDeletePassword(''); setConfirmDelete(true) }}
                style={{ minHeight: TOUCH_MIN }}
                className={`justify-center rounded-full px-4 active:opacity-60 ${interactive('hover:bg-surface-muted')}`}
              >
                <AppText variant="bodySemibold" color="secondary">{t('settings.deleteAccount.label')}</AppText>
              </Pressable>
            </View>
          )}
          </View>
          </View>
        </View>
      </ScrollView>

      {toastView ? (
        <Toast
          variant={toastView.variant}
          // A new one is a new toast: it times itself from when it is mounted.
          key={toastView.title}
          title={toastView.title}
          description={toastView.description}
          action={toastView.action}
          onDismiss={() => setToast(null)}
        />
      ) : null}

      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} />
      <LanguageSheet
        open={languageOpen}
        value={preference}
        onSelect={(p) => { void setPreference(p) }}
        onClose={() => setLanguageOpen(false)}
      />
      {signOut.sheet}
      <ConfirmSheet
        open={confirmDelete}
        icon={Trash2}
        destructive
        title={t('settings.deleteAccount.sheetTitle')}
        message={t('settings.deleteAccount.sheetMessage')}
        confirmLabel={t('settings.deleteAccount.confirm')}
        busyLabel={t('common.deleting')}
        busy={deleteAccount.busy}
        confirmDisabled={!deletePassword}
        error={deleteAccount.error}
        onConfirm={() => { void deleteAccount.run() }}
        onCancel={() => { setConfirmDelete(false); setDeletePassword('') }}
      >
        <PasswordField
          id="delete-account-password"
          label={t('settings.account.password.current')}
          value={deletePassword}
          onChangeText={setDeletePassword}
          textContentType="password"
        />
      </ConfirmSheet>
    </Screen>
  )
}
