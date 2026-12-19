import { useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Platform, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import {
  CalendarDays,
  Clock,
  Database,
  Dumbbell,
  KeyRound,
  Languages,
  LogOut,
  Mail,
  Minus,
  Moon,
  Plus,
  Route,
  Scale,
  ShieldCheck,
  Star,
  Timer,
  Trash2,
  User,
} from '../../../src/components/ui/icons'
import { useAsyncAction,
  useTranslation,
  languageChoiceLabel,
  memberSince,
  yearReview,
  sanitizeNumericInput,
} from '@lyftr/shared'
import {
  AppText,
  Button,
  ConfirmSheet,
  ErrorState,
  Field,
  IconButton,
  Muted,
  PasswordField,
  NumberField,
  PageHeader,
  Screen, scrollBleed,
  SegmentedControl,
  SettingsGroup,
  SettingsRow,
  Toast,
  Toggle,
  type ToastVariant,
} from '../../../src/components/ui'
import { client, useAuthStore, useDisplayName, useLanguageStore, useServerInfo, useSettingsStore, useLogOutbox, useWorkoutOutbox, useWorkoutSession } from '../../../src/lib/lyftr'
import { useSignOut } from '../../../src/components/shell/useSignOut'
import { ServerSection } from '../../../src/components/settings/ServerSection'
import { LanguageSheet } from '../../../src/components/settings/LanguageSheet'
import { ExerciseCacheAdmin } from '../../../src/components/settings/ExerciseCacheAdmin'
import { useTheme } from '../../../src/theme/useTheme'
import { useSessionPillInset } from '../../../src/components/workouts/SessionPill'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { PRIVACY_URL } from '../../../src/lib/siteLinks'

const REST_PRESETS = [60, 90, 120, 180]

// Which toast is up, not its words: the title and the failure sentence are made at render, so a
// toast on screen follows a live language switch.
type ToastState = 'saved' | 'saveTargets' | 'changeUnit' | 'changeDistanceUnit'

export default function SettingsScreen() {
  const pillInset = useSessionPillInset()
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
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const updateSettings = useSettingsStore((s) => s.update)
  const setWorkoutLayout = useSettingsStore((s) => s.setWorkoutLayout)
  const setRestEnabled = useSettingsStore((s) => s.setRestEnabled)
  const setRestSeconds = useSettingsStore((s) => s.setRestSeconds)

  const { mode, setMode, colors, accent } = useTheme()

  const [toast, setToast] = useState<ToastState | null>(null)

  // Macro/calorie targets are the one batch-saved (server-side) block — mirror web:
  // edit locally as text, PUT on "Save". Everything else writes on change.
  const [targets, setTargets] = useState({ calorie_target: '', protein_target: '', carb_target: '', fat_target: '' })

  const [showCustomRest, setShowCustomRest] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // Seed the target inputs from the server-backed settings whenever they change (initial
  // load or a change synced from another device).
  useEffect(() => {
    setTargets({
      calorie_target: String(settings.calorie_target),
      protein_target: String(settings.protein_target),
      carb_target: String(settings.carb_target),
      fat_target: String(settings.fat_target),
    })
  }, [settings.calorie_target, settings.protein_target, settings.carb_target, settings.fat_target])

  const restEnabled = settings.rest_enabled ?? true
  const restCur = settings.rest_seconds_default ?? 90
  const restIsCustom = !REST_PRESETS.includes(restCur)
  const restCustomActive = restIsCustom || showCustomRest

  const onDigits = (key: keyof typeof targets) => (t: string) =>
    setTargets((p) => ({ ...p, [key]: sanitizeNumericInput(t, 'numeric') }))

  const saveTargets = useAsyncAction(async () => {
    await updateSettings({
      calorie_target: parseInt(targets.calorie_target) || 0,
      protein_target: parseInt(targets.protein_target) || 0,
      carb_target: parseInt(targets.carb_target) || 0,
      fat_target: parseInt(targets.fat_target) || 0,
    })
    setToast('saved')
  }, t('settings.targets.saveFailed'))

  const handleSaveTargets = () => { void saveTargets.run() }

  // The unit toggle used to call updateSettings() bare, so a failed PUT was a floating
  // rejection: nothing told the user, and the app kept showing the unit the server had
  // refused until the next launch quietly flipped it back. The store rolls the value
  // back now; this is what says why.
  const changeUnit = useAsyncAction(async (unit: 'lbs' | 'kg') => {
    await updateSettings({ weight_unit: unit })
  }, t('settings.targets.weightUnit.changeFailedShort'))

  const changeDistanceUnit = useAsyncAction(async (unit: 'km' | 'mi') => {
    await updateSettings({ distance_unit: unit })
  }, t('settings.targets.distanceUnit.changeFailedShort'))

  const deleteAccount = useAsyncAction(async () => {
    await client.userAPI.deleteAccount(deletePassword)
    // Their queued workouts, weigh-ins and food go with the account; they could never upload again.
    if (user) {
      await useWorkoutOutbox.getState().removeForUser(user.id).catch(() => {})
      await useLogOutbox.getState().removeForUser(user.id).catch(() => {})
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
    if (saveTargets.failureKey) setToast('saveTargets')
  }, [saveTargets.failureKey])

  useEffect(() => {
    if (changeUnit.failureKey) setToast('changeUnit')
  }, [changeUnit.failureKey])

  useEffect(() => {
    if (changeDistanceUnit.failureKey) setToast('changeDistanceUnit')
  }, [changeDistanceUnit.failureKey])

  const toastView: { variant: ToastVariant; title: string; description?: string } | null =
    toast === 'saved' ? { variant: 'success', title: t('settings.targets.saved') }
    : toast === 'saveTargets' ? { variant: 'error', title: t('settings.targets.saveFailed'), description: saveTargets.error }
    : toast === 'changeUnit' ? { variant: 'error', title: t('settings.targets.weightUnit.changeFailedTitle'), description: changeUnit.error }
    : toast === 'changeDistanceUnit' ? { variant: 'error', title: t('settings.targets.distanceUnit.changeFailedTitle'), description: changeDistanceUnit.error }
    : null

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: pillInset }}>
        <View className="gap-6 py-4">
          {/* Back — Settings is reached from the Home avatar (no longer a footer tab). */}
          <PageHeader
            back={showBack ? { onPress: () => (router.canGoBack() ? router.back() : router.navigate('/')), label: t('common.goBack') } : undefined}
            title={t('settings.title')}
            subtitle={t('settings.subtitle')}
          />

          {/* Account */}
          <SettingsGroup title={t('settings.account.title')}>
            {/* Shows what the greeting will actually say, so the fallback is visible
                without opening anything: the email's local part until a name is set.
                SettingsRow truncates its value to one line, which the dashboard heading
                deliberately does not — a row is a fixed-height nav affordance and the
                full name is one tap away, where the heading IS the content. */}
            <SettingsRow
              icon={User}
              label={t('settings.account.name.label')}
              value={name}
              chevron
              href="/settings/name"
              onPress={() => router.push('/settings/name')}
            />
            <SettingsRow
              icon={Mail}
              label={t('settings.account.email.label')}
              value={user?.email ?? '—'}
              divider
              chevron
              href="/settings/email"
              onPress={() => router.push('/settings/email')}
            />
            <SettingsRow icon={CalendarDays} label={t('settings.account.memberSince.label')} value={memberSince(user?.created_at)} divider />
            <SettingsRow
              icon={KeyRound}
              label={t('settings.account.password.label')}
              description={t('settings.account.password.description')}
              divider
              chevron
              href="/settings/password"
              onPress={() => router.push('/settings/password')}
            />
            {yearReview(serverInfo) ? (
              <SettingsRow
                icon={Star}
                label={t('yearReview.settingsRow')}
                divider
                chevron
                href="/year-review"
                onPress={() => router.push('/year-review')}
              />
            ) : null}
          </SettingsGroup>

          {/* Appearance */}
          <SettingsGroup title={t('settings.appearance.title')}>
            <SettingsRow
              icon={Moon}
              label={t('settings.appearance.darkMode.label')}
              description={t('settings.appearance.darkMode.description')}
              right={
                <Toggle
                  value={mode === 'dark'}
                  onValueChange={(on) => setMode(on ? 'dark' : 'light')}
                  accessibilityLabel={t('settings.appearance.darkMode.label')}
                />
              }
            />
            <SettingsRow
              icon={Languages}
              label={t('settings.language.label')}
              value={languageChoiceLabel(preference)}
              chevron
              onPress={() => setLanguageOpen(true)}
              divider
            />
          </SettingsGroup>

          {/* Workout */}
          <SettingsGroup title={t('settings.workout.title')} footnote={t('settings.workout.footnote')}>
            <SettingsRow
              icon={Dumbbell}
              label={t('settings.workout.defaultView.label')}
              below={
                <SegmentedControl
                  value={settings.workout_layout ?? 'list'}
                  onChange={setWorkoutLayout}
                  options={[
                    { value: 'list', label: t('settings.workout.layout.list') },
                    { value: 'gym', label: t('settings.workout.layout.gym') },
                  ]}
                />
              }
            />
            <SettingsRow
              icon={Timer}
              label={t('settings.workout.restTimer.label')}
              description={t('settings.workout.restTimer.description')}
              divider
              right={
                <Toggle value={restEnabled} onValueChange={setRestEnabled} accessibilityLabel={t('settings.workout.restTimer.label')} />
              }
            />
            {/* Dependent sub-setting: shown but dimmed + inert when the timer is off (the value
                is preserved, matching web). */}
            <View pointerEvents={restEnabled ? 'auto' : 'none'} style={{ opacity: restEnabled ? 1 : 0.4 }}>
              <SettingsRow
                icon={Clock}
                label={t('settings.workout.defaultRest.label')}
                divider
                below={
                  <View className="gap-3">
                    <SegmentedControl
                      value={restCustomActive ? 'custom' : String(restCur)}
                      onChange={(v) => {
                        if (v === 'custom') {
                          setShowCustomRest(true)
                        } else {
                          setShowCustomRest(false)
                          setRestSeconds(Number(v))
                        }
                      }}
                      options={[
                        ...REST_PRESETS.map((s) => ({ value: String(s), label: t('settings.workout.defaultRest.preset', { seconds: s }) })),
                        { value: 'custom', label: restIsCustom ? t('settings.workout.defaultRest.preset', { seconds: restCur }) : t('workouts.rest.custom') },
                      ]}
                    />
                    {restCustomActive ? (
                      <View className="flex-row items-center justify-center gap-3">
                        <IconButton
                          icon={Minus}
                          label={t('settings.workout.defaultRest.decrease')}
                          variant="secondary"
                          size="md"
                          onPress={() => setRestSeconds(Math.max(0, restCur - 5))}
                        />
                        <View className="w-28 flex-row items-center justify-center gap-1 rounded-xl border border-surface-border bg-surface-overlay py-1">
                          <Clock size={13} color={colors.txMuted} />
                          <View className="w-16">
                            <NumberField
                              value={String(restCur)}
                              onChange={(v) => setRestSeconds(Math.max(0, Math.min(3600, Number(v) || 0)))}
                              inputMode="numeric"
                              accessibilityLabel={t('settings.workout.defaultRest.customLabel')}
                            />
                          </View>
                        </View>
                        <IconButton
                          icon={Plus}
                          label={t('settings.workout.defaultRest.increase')}
                          variant="secondary"
                          size="md"
                          onPress={() => setRestSeconds(Math.min(3600, restCur + 5))}
                        />
                      </View>
                    ) : null}
                  </View>
                }
              />
            </View>
          </SettingsGroup>

          {/* Units & Targets — the only server-backed, editable block on this screen.

              Withheld rather than filled with defaults: the store falls back to
              2000/150/250/65 so the rest of the app keeps working, and Save would PUT
              those straight over the user's real targets. */}
          {!loaded && !settingsLoadFailed ? (
            <SettingsGroup title={t('settings.targets.title')}>
              <View className="items-center py-8"><ActivityIndicator color={accent} /></View>
            </SettingsGroup>
          ) : settingsLoadFailed ? (
            <SettingsGroup title={t('settings.targets.title')}>
              <ErrorState
                size="section"
                title={t('settings.targets.loadFailed')}
                message={t('settings.targets.loadFailedHint')}
                onRetry={() => { void fetchSettings() }}
              />
            </SettingsGroup>
          ) : (
          <SettingsGroup title={t('settings.targets.title')} footnote={t('settings.targets.footnote')}>
            <SettingsRow
              icon={Scale}
              label={t('settings.targets.weightUnit.label')}
              below={
                <SegmentedControl
                  value={settings.weight_unit}
                  onChange={(u) => { void changeUnit.run(u) }}
                  options={[
                    { value: 'lbs', label: 'lbs' },
                    { value: 'kg', label: 'kg' },
                  ]}
                />
              }
            />
            <SettingsRow
              icon={Route}
              label={t('settings.targets.distanceUnit.label')}
              below={
                <SegmentedControl
                  value={settings.distance_unit ?? (settings.weight_unit === 'kg' ? 'km' : 'mi')}
                  onChange={(u) => { void changeDistanceUnit.run(u) }}
                  options={[
                    { value: 'km', label: 'km' },
                    { value: 'mi', label: 'mi' },
                  ]}
                />
              }
            />
            <View className="gap-3 border-t border-surface-border py-4">
              <Field
                label={t('settings.targets.calorie.label')}
                keyboardType="number-pad"
                value={targets.calorie_target}
                onChangeText={onDigits('calorie_target')}
                rightSlot={<Muted className="text-xs">kcal</Muted>}
              />
              <Field
                label={t('settings.targets.protein.label')}
                keyboardType="number-pad"
                value={targets.protein_target}
                onChangeText={onDigits('protein_target')}
                rightSlot={<Muted className="text-xs">g</Muted>}
              />
              <Field
                label={t('settings.targets.carb.label')}
                keyboardType="number-pad"
                value={targets.carb_target}
                onChangeText={onDigits('carb_target')}
                rightSlot={<Muted className="text-xs">g</Muted>}
              />
              <Field
                label={t('settings.targets.fat.label')}
                keyboardType="number-pad"
                value={targets.fat_target}
                onChangeText={onDigits('fat_target')}
                rightSlot={<Muted className="text-xs">g</Muted>}
              />
              <Button title={t('settings.targets.save')} onPress={handleSaveTargets} loading={saveTargets.busy} className="mt-1" />
            </View>
          </SettingsGroup>
          )}

          <ServerSection />

          {user?.is_admin ? <ExerciseCacheAdmin /> : null}

          {/* Data */}
          <SettingsGroup title={t('settings.data.group')}>
            <SettingsRow
              icon={Database}
              label={t('settings.data.row.label')}
              description={t('settings.data.row.description')}
              chevron
              href="/settings/data"
              onPress={() => router.push('/settings/data')}
            />
          </SettingsGroup>

          {/* Account actions */}
          <SettingsGroup title={t('settings.danger.actionsTitle')}>
            <SettingsRow icon={LogOut} tint="muted" label={t('settings.signOut.label')} onPress={signOut.request} chevron />
            <SettingsRow
              icon={ShieldCheck}
              tint="muted"
              label={t('settings.privacy.label')}
              description={t('settings.privacy.description')}
              href={PRIVACY_URL}
              onPress={() => { Linking.openURL(PRIVACY_URL).catch(() => {}) }}
              chevron
              divider
            />
            <SettingsRow
              icon={Trash2}
              label={t('settings.deleteAccount.label')}
              description={t('settings.deleteAccount.description')}
              destructive
              divider
              onPress={() => { deleteAccount.reset(); setDeletePassword(''); setConfirmDelete(true) }}
            />
          </SettingsGroup>
        </View>
      </ScrollView>

      {toastView ? (
        <Toast
          variant={toastView.variant}
          title={toastView.title}
          description={toastView.description}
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
