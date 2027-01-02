// The reminder as the person meets it: the page that sets its time, the same controls in the app's
// settings and on the climb, and what the phone holds next.
import { useEffect, useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { dayToLocalDate, i18n, restAlertInForce, useTranslation, type Translate } from '@lyftr/shared'
import { formatPattern } from '@lyftr/shared/src/utils/datePattern'
import { AppText, Button, COMPACT_MAX_FONT_SCALE, SegmentedControl, SettingsRow, Sheet, SheetHead, Toggle, interactive } from '../ui'
import { Icon } from '../ui/Icon'
import { Minus, Plus } from '../ui/icons'
import { haptic } from '../../lib/haptics'
import { useNotificationPermission } from '../../lib/notificationPermission'
import { phoneNotifications } from '../../lib/notifications'
import { restAlertPhone, useRestAlert } from '../../lib/restAlert'
import { useGoalsShown } from './shown'
import { Page } from './Ask'
import { QuietLink } from './bits'
import type { Planned } from './reminder'
import { clockNow, reminderChannel, useReminderPlan } from './reminders'
import { keep, loadGoals, useGoalKept } from './store'

export const PRESETS = [['08:00', 'morning'], ['12:00', 'midday'], ['18:00', 'evening']] as const
const STEP = 15

export function shift(time: string, by: number): string {
  const [h, m] = time.split(':').map(Number)
  const at = (h * 60 + m + by + 1440) % 1440
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}

const clock = (t: Translate, time: string) => {
  const [h, m] = time.split(':').map(Number)
  return formatPattern(new Date(2000, 0, 1, h, m), t('goals.remind.clock'), i18n.language)
}

/** "Wed 8:00". */
export const whenText = (t: Translate, one: Planned) =>
  `${formatPattern(dayToLocalDate(one.day), 'EEE', i18n.language)} ${clock(t, one.time)}`

/** On from now: a day that has already passed its time starts tomorrow. */
export const remindFromNow = () => keep({ remind: true, remindSince: clockNow() })

function Turn({ by, label, onPress }: { by: typeof Minus; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.commit(); onPress() }}
      className={`h-12 w-12 items-center justify-center rounded-full border border-surface-border bg-surface-raised active:opacity-70 ${interactive}`}>
      <Icon icon={by} size={20} />
    </Pressable>
  )
}

/** Morning, midday or evening, and the clock time, a quarter of an hour at a press. */
export function TimeChoice({ value, onChange }: { value: string; onChange: (time: string) => void }) {
  const { t } = useTranslation()
  return (
    <View className="gap-3">
      <SegmentedControl<string> value={value} onChange={onChange}
        options={PRESETS.map(([time, name]) => ({ value: time, label: t(`goals.remind.${name}`) }))} />
      <View className="flex-row items-center justify-center gap-5">
        <Turn by={Minus} label={t('goals.remind.earlier')} onPress={() => onChange(shift(value, -STEP))} />
        <AppText testID="remind-time" variant="heading" role="none" aria-live="polite" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="min-w-[128px] text-center text-[32px] leading-[40px]">{clock(t, value)}</AppText>
        <Turn by={Plus} label={t('goals.remind.later')} onPress={() => onChange(shift(value, STEP))} />
      </View>
    </View>
  )
}

/** After "Yes, remind me": when, then the phone's own question. A no there is not asked about again. */
export function TimePage({ step, total, onBack, onDone }: { step: number; total: number; onBack: () => void; onDone: () => void }) {
  const { t } = useTranslation()
  const { remindAt } = useGoalKept()
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)

  if (blocked) {
    return (
      <Page step={step} total={total} onBack={onBack} pose="mascotRest" title={t('goals.remind.blocked')} subtitle={t('goals.remind.blockedSays')}
        cta={{ label: t('goals.start.next'), onPress: onDone }}
        others={[{ label: t('workouts.activity.openSettings'), onPress: () => { void Linking.openSettings() } }]} />
    )
  }
  const set = async () => {
    if (busy) return
    haptic.commit()
    setBusy(true)
    const yes = await phoneNotifications.ask(reminderChannel(t)).catch(() => false)
    setBusy(false)
    // Kept either way: allowed later in the phone's settings, it starts by itself.
    remindFromNow()
    if (yes) onDone()
    else setBlocked(true)
  }
  return (
    <Page step={step} total={total} onBack={onBack} pose="mascotRest" title={t('goals.remind.when')} subtitle={t('goals.remind.sub')}
      cta={{ label: t('goals.remind.set'), busy, arrow: false, onPress: () => { void set() } }}>
      <TimeChoice value={remindAt} onChange={(time) => keep({ remindAt: time })} />
    </Page>
  )
}

/** On or off, the time, and what stands in the way. */
export function ReminderControls({ divider, saidAbove }: { divider?: boolean; /** The row above says that notifications are off. */ saidAbove?: boolean }) {
  const { t } = useTranslation()
  const { remind, remindAt } = useGoalKept()
  const { permission, refresh } = useNotificationPermission(phoneNotifications.supported() ? phoneNotifications.permission : undefined)
  const wanted = remind === true
  // Off until the phone allows it: nothing would go off before that.
  const on = wanted && permission === 'granted'
  // On from the yes, not from when it was first wanted: else a time already past today would put the
  // next one a week off.
  const askPhone = () => { void phoneNotifications.ask(reminderChannel(t)).catch(() => false).then((yes) => { refresh(); if (yes) remindFromNow(); else keep({}) }) }
  return (
    <View testID="goal-reminder">
      <SettingsRow label={t('goals.remind.label')} description={t('goals.remind.says')} divider={divider}
        right={<Toggle value={on} accessibilityLabel={t('goals.remind.label')} onValueChange={(next) => {
          if (!next) { keep({ remind: false }); return }
          remindFromNow()
          if (permission === 'undetermined') askPhone()
        }} />} />
      {wanted ? (
        <View className="gap-2 pb-3">
          <TimeChoice value={remindAt} onChange={(time) => keep({ remindAt: time })} />
          {permission === 'denied' && !saidAbove ? (
            <View className="gap-2 pt-1">
              <AppText variant="bodySemibold">{t('goals.remind.blocked')}</AppText>
              <AppText variant="caption" color="secondary">{t('goals.remind.blockedSays')}</AppText>
              <Button title={t('workouts.activity.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings() }} />
            </View>
          ) : null}
          {permission === 'undetermined' ? <Button title={t('workouts.rest.buzz.turnOn')} variant="secondary" onPress={askPhone} /> : null}
        </View>
      ) : null}
    </View>
  )
}

/** In the app's settings, under the rest alert. Nothing until a goal is on. */
export function ReminderRow() {
  const { current, ready } = useGoalKept()
  const shown = useGoalsShown()
  useEffect(() => { void loadGoals() }, [])
  // One notice for one permission: the rest alert's row, just above, has it when it wants to alert.
  const restSays = useRestAlert((s) => restAlertInForce(s) !== 'off') && restAlertPhone.supported()
  if (!shown || !phoneNotifications.supported() || !ready || !current) return null
  return <ReminderControls divider saidAbove={restSays} />
}

/** "Next reminder: Wed 8:00", as the phone holds it. */
export function NextReminder() {
  const { t } = useTranslation()
  const [next] = useReminderPlan((s) => s.planned)
  return <AppText testID="next-reminder" variant="caption" color="secondary">{next ? t('goals.remind.next', { when: whenText(t, next) }) : t('goals.remind.none')}</AppText>
}

/** Under the climb's button: what comes next, and a way to change it. */
export function ClimbReminder() {
  const { t } = useTranslation()
  const { remind } = useGoalKept()
  const [next] = useReminderPlan((s) => s.planned)
  const [open, setOpen] = useState(false)
  if (!phoneNotifications.supported()) return null
  const says = !remind ? t('goals.remind.offLink') : next ? t('goals.remind.next', { when: whenText(t, next) }) : t('goals.remind.label')
  return (
    <>
      <QuietLink title={says} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy="goal-reminder-title">
        {open ? (
          <View>
            <SheetHead titleId="goal-reminder-title" title={t('goals.remind.title')} onClose={() => setOpen(false)} />
            <View className="px-[22px] pt-2"><ReminderControls /></View>
          </View>
        ) : null}
      </Sheet>
    </>
  )
}
