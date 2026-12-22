import { useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction,
  useTranslation,
  languageChoiceLabel,
  memberSince,
  yearReview,
  sanitizeNumericInput,
  dataImport,
  uiMessage,
  formatNumber,
  platesFor,
  recapYearFor,
  todayStr,
  type UiMessage,
} from '@lyftr/shared'
import {
  AppText,
  Button,
  ConfirmSheet,
  ErrorState,
  Field,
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
import { useEditedFields } from '../../../src/lib/useEditedFields'
import { client, useAuthStore, useDisplayName, useLanguageStore, useServerInfo, useServerStore, useThemeStore, useSettingsStore, useLogOutbox, useWorkoutOutbox, useWorkoutSession } from '../../../src/lib/lyftr'
import { serverHost } from '../../../src/lib/pendingUploads'
import { useSignOut } from '../../../src/components/shell/useSignOut'
import { ServerSection } from '../../../src/components/settings/ServerSection'
import { LanguageSheet } from '../../../src/components/settings/LanguageSheet'
import { DeveloperSettings } from '../../../src/components/settings/developerSettings'
import { ExerciseCacheAdmin } from '../../../src/components/settings/ExerciseCacheAdmin'
import { useTheme } from '../../../src/theme/useTheme'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { PRIVACY_URL } from '../../../src/lib/siteLinks'
import { InlineRow, LookPicker, PlatePictures, RestChips } from '../../../src/components/settings/SettingsParts'
import appConfig from '../../../app.json'
import { Trash2 } from '../../../src/components/ui/icons'

// Which toast is up, not its words: the title and the failure sentence are made at render, so a
// toast on screen follows a live language switch.
type ToastState =
  | { kind: 'saved' }
  | { kind: 'saveTargets' }
  | { kind: 'changeUnit' }
  | { kind: 'unit'; was: 'lbs' | 'kg'; now: 'lbs' | 'kg' }
  | { kind: 'refused'; cause: unknown }

export default function SettingsScreen() {
  const barInset = useTabBarInset()
  // Beside the web sidebar Settings is opened from any page, so a back link labelled Home
  // was wrong as often as not, and no other top-level page carries one.
  const { lg } = useBreakpoint()
  const showBack = !(Platform.OS === 'web' && lg)
  const { t } = useTranslation()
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
  const setWorkoutLayout = useSettingsStore((s) => s.setWorkoutLayout)
  const setRestEnabled = useSettingsStore((s) => s.setRestEnabled)
  const setRestSeconds = useSettingsStore((s) => s.setRestSeconds)

  const { colors, accent } = useTheme()
  const look = useThemeStore((s) => s.choice)
  const setLook = useThemeStore((s) => s.setMode)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const cloudOffered = useServerStore((s) => s.cloudOffered)

  const [toast, setToast] = useState<ToastState | null>(null)

  // Macro/calorie targets are the one batch-saved (server-side) block: edit locally as text, PUT on
  // "Save", and only what was changed. Everything else writes on change.
  const targets = useEditedFields({
    calorie_target: settings.calorie_target,
    protein_target: settings.protein_target,
    carb_target: settings.carb_target,
    fat_target: settings.fat_target,
  })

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
          { value: 'lbs', label: 'lbs' },
          { value: 'kg', label: 'kg' },
        ]}
      />
    </InlineRow>
  )

  const restEnabled = settings.rest_enabled ?? true
  const restCur = settings.rest_seconds_default ?? 90

  const onDigits = (key: keyof typeof targets.text) => (t: string) =>
    targets.set(key, sanitizeNumericInput(t, 'numeric'))

  const saveTargets = useAsyncAction(async () => {
    const changed = targets.changes()
    const restore = targets.hold()
    if (Object.keys(changed).length > 0) {
      try {
        await updateSettings(changed)
      } catch (err) {
        restore()
        throw err
      }
    }
    setToast({ kind: 'saved' })
  }, t('settings.targets.saveFailed'))

  const handleSaveTargets = () => { void saveTargets.run() }

  // The unit toggle used to call updateSettings() bare, so a failed PUT was a floating
  // rejection: nothing told the user, and the app kept showing the unit the server had
  // refused until the next launch quietly flipped it back. The store rolls the value
  // back now; this is what says why.
  const changeUnit = useAsyncAction(async (unit: 'lbs' | 'kg') => {
    const was = settings.weight_unit
    await updateSettings({ weight_unit: unit })
    setToast({ kind: 'unit', was, now: unit })
  }, t('settings.targets.weightUnit.changeFailedShort'))

  const deleteAccount = useAsyncAction(async () => {
    await client.userAPI.deleteAccount(deletePassword)
    // Their queued workouts, weigh-ins and food go with the account; they could never upload again.
    if (user) {
      await useWorkoutOutbox.getState().removeForUser(user.id).catch(() => {})
      await useLogOutbox.getState().removeForUser(user.id).catch(() => {})
      await useSettingsStore.getState().dropOnboarding()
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
    if (saveTargets.failureKey) setToast({ kind: 'saveTargets' })
  }, [saveTargets.failureKey])

  useEffect(() => {
    if (changeUnit.failureKey) setToast({ kind: 'changeUnit' })
  }, [changeUnit.failureKey])

  const toastView: { variant: ToastVariant; title: string; description?: string; action?: { label: string; onPress: () => void } } | null =
    !toast ? null
    : toast.kind === 'saved' ? { variant: 'success', title: t('settings.targets.saved') }
    : toast.kind === 'saveTargets' ? { variant: 'error', title: t('settings.targets.saveFailed'), description: saveTargets.error }
    : toast.kind === 'changeUnit' ? { variant: 'error', title: t('settings.targets.weightUnit.changeFailedTitle'), description: changeUnit.error }
    : toast.kind === 'refused' ? { variant: 'error', title: t('settings.saveFailed'), description: uiMessage({ key: 'settings.saveFailedHint', cause: toast.cause } as UiMessage) }
    : { variant: 'success', title: t('settings.training.unitChanged', { unit: toast.now }), action: { label: t('common.undo'), onPress: () => { void changeUnit.run(toast.was) } } }

  const unitShown = assumedUnit && (!loaded || settingsLoadFailed) ? assumedUnit : settings.weight_unit
  const ready = loaded && !settingsLoadFailed
  const host = serverUrl ? serverHost(serverUrl) : t('settings.server.backend.default')
  const year = yearReview(serverInfo) ? recapYearFor(todayStr()).year : null
  const plates = platesFor(unitShown, settings).sizes

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: barInset }}>
        <View className="gap-6 py-4">
          {/* Back — Settings is reached from the Home avatar (no longer a footer tab). */}
          {showBack ? <PageHeader back={{ onPress: () => (router.canGoBack() ? router.back() : router.navigate('/')), label: t('common.goBack') }} /> : null}

          <View>
            <View className="flex-row items-center gap-3.5 pb-2">
              <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-[58px] w-[58px] items-center justify-center rounded-full bg-cta">
                <AppText variant="heading" style={{ color: colors.ctaInk }} maxFontSizeMultiplier={1.3}>{name.slice(0, 1).toUpperCase()}</AppText>
              </View>
              <View className="min-w-0 flex-1">
                <AppText variant="title" numberOfLines={2}>{t('settings.title')}</AppText>
                <Muted>{t('settings.account.since', { when: memberSince(user?.created_at) })}</Muted>
              </View>
            </View>
            {/* Shows what the greeting will actually say, so the fallback is visible
                without opening anything: the email's local part until a name is set. */}
            <SettingsRow label={t('settings.account.name.label')} value={name} chevron href="/settings/name" onPress={() => router.push('/settings/name')} />
            <SettingsRow label={t('settings.account.email.label')} value={user?.email ?? '—'} divider chevron href="/settings/email" onPress={() => router.push('/settings/email')} />
            <SettingsRow label={t('settings.account.password.label')} description={t('settings.account.password.description')} divider chevron href="/settings/password" onPress={() => router.push('/settings/password')} />
          </View>

          <SettingsGroup title={t('settings.training.title')}>
            {/* The account's unit, or the answer standing in for it. A read that failed with no
                answer offers none: it would be a guess. */}
            {assumedUnit && !ready ? unitRow(assumedUnit, assumeUnit)
              : ready ? unitRow(settings.weight_unit, (u) => { void changeUnit.run(u) })
                : null}
            <InlineRow label={t('settings.workout.defaultView.label')} divider={ready || !!assumedUnit}>
              <SegmentedControl
                value={settings.workout_layout ?? 'gym'}
                onChange={setWorkoutLayout}
                options={[
                  { value: 'gym', label: t('settings.workout.layout.gym') },
                  { value: 'list', label: t('settings.workout.layout.list') },
                ]}
              />
            </InlineRow>
            <SettingsRow
              label={t('settings.workout.restTimer.label')}
              description={t('settings.workout.restTimer.description')}
              divider
              right={<Toggle value={restEnabled} onValueChange={setRestEnabled} accessibilityLabel={t('settings.workout.restTimer.label')} />}
            />
            {restEnabled ? <RestChips value={restCur} onChange={setRestSeconds} /> : null}
            <SettingsRow
              label={t('settings.plates.title')}
              right={<PlatePictures unit={unitShown} settings={settings} />}
              divider
              chevron
              href="/settings/plates"
              onPress={() => router.push('/settings/plates')}
              accessibilityValue={plates.map((p) => formatNumber(p, { decimals: 2 })).join(', ')}
            />
            <SettingsRow
              label={t('settings.workout.lessMotion.label')}
              description={t('settings.workout.lessMotion.description')}
              divider
              right={<Toggle value={!!settings.less_motion} onValueChange={(on) => save({ less_motion: on })} accessibilityLabel={t('settings.workout.lessMotion.label')} />}
            />
          </SettingsGroup>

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
              <View className="gap-3 border-t border-surface-border py-4">
                <AppText variant="subheading" headingLevel={3}>{t('settings.food.targets')}</AppText>
                <Field
                  label={t('settings.targets.calorie.label')}
                  keyboardType="number-pad"
                  value={targets.text.calorie_target}
                  onChangeText={onDigits('calorie_target')}
                  rightSlot={<Muted className="text-xs">kcal</Muted>}
                />
                <Field
                  label={t('settings.targets.protein.label')}
                  keyboardType="number-pad"
                  value={targets.text.protein_target}
                  onChangeText={onDigits('protein_target')}
                  rightSlot={<Muted className="text-xs">g</Muted>}
                />
                <Field
                  label={t('settings.targets.carb.label')}
                  keyboardType="number-pad"
                  value={targets.text.carb_target}
                  onChangeText={onDigits('carb_target')}
                  rightSlot={<Muted className="text-xs">g</Muted>}
                />
                <Field
                  label={t('settings.targets.fat.label')}
                  keyboardType="number-pad"
                  value={targets.text.fat_target}
                  onChangeText={onDigits('fat_target')}
                  rightSlot={<Muted className="text-xs">g</Muted>}
                />
                <Button title={t('settings.targets.save')} onPress={handleSaveTargets} loading={saveTargets.busy} className="mt-1" />
              </View>
            )}
          </SettingsGroup>

          <SettingsGroup title={t('settings.look.title')}>
            <LookPicker value={look} onChange={(v) => { void setLook(v) }} />
            <SettingsRow label={t('settings.language.label')} value={languageChoiceLabel(preference)} chevron onPress={() => setLanguageOpen(true)} />
          </SettingsGroup>

          <SettingsGroup title={t('settings.yourData.title')}>
            {year ? (
              <SettingsRow label={t('yearReview.settingsRow')} value={String(year)} chevron href="/year-review" onPress={() => router.push('/year-review')} />
            ) : null}
            {dataImport(serverInfo) ? (
              <SettingsRow label={t('settings.data.import.bring.title')} divider={!!year} chevron href="/settings/bring" onPress={() => router.push('/settings/bring')} />
            ) : null}
            <SettingsRow label={t('settings.data.export.takeOut')} divider={!!year || dataImport(serverInfo)} chevron href="/settings/data" onPress={() => router.push('/settings/data')} />
          </SettingsGroup>

          {/* With a cloud offered, moving between it and an own server stays on this page: one tap
              and one confirm. Without it the server is a line that opens its own page. */}
          {cloudOffered ? <ServerSection /> : (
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

          {user?.is_admin ? <ExerciseCacheAdmin /> : null}

          {DeveloperSettings ? <DeveloperSettings /> : null}

          <SettingsGroup title={t('settings.about.title')}>
            <SettingsRow
              label={t('settings.privacy.label')}
              href={PRIVACY_URL}
              onPress={() => { Linking.openURL(PRIVACY_URL).catch(() => {}) }}
              chevron
            />
            <SettingsRow label="Lyftr" value={appConfig.expo.version} divider />
          </SettingsGroup>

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
