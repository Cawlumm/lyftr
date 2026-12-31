// Android's alert at the end of a rest: one notification, set for the instant the rest ends. The
// iPhone's is native (modules/workout-activity, RestAlarm.swift), because a press on its lock
// screen card moves the rest while JavaScript sleeps. Android has no such card, so a rest only
// changes while the app runs. docs/guides/live-activity.md.
import { AppState, Platform } from 'react-native'
import { i18n, type RestAlertMode } from '@lyftr/shared'
import { useWorkoutSession } from './lyftr'
import { usePermissionStore } from './notificationPermission'
import { phoneNotifications } from './notifications'
import type { Channel } from './notifications.types'
import { useRestAlert } from './restAlert'

export const REST_END_ID = 'lyftr.rest-end'
/** Where a tap on it leads (useRestAlertTap). */
export const REST_OPENS = '/workouts/active'

const BUZZ = [0, 400, 200, 400]

/** Two channels: what a channel does cannot be changed once Android has it. */
export const restChannel = (mode: Exclude<RestAlertMode, 'off'>): Channel => ({
  id: `lyftr.rest-${mode}`,
  name: `${i18n.t('settings.workout.restAlert.label')}: ${i18n.t(`settings.workout.restAlert.${mode}`)}`,
  sound: mode === 'sound',
  vibrate: BUZZ,
})

/** Returns the way to stop, or null where this is not the one that alerts. */
export function startRestAlarm(): (() => void) | null {
  if (Platform.OS !== 'android') return null
  let held = ''
  let heldAt = 0
  let line: Promise<unknown> = Promise.resolve()
  const then = (work: () => Promise<unknown>) => { line = line.then(work).catch(() => {}) }

  const sync = () => {
    const { session, restEndsAt, restPausedRemainingMs } = useWorkoutSession.getState()
    const { mode } = useRestAlert.getState()
    const at = session && restPausedRemainingMs == null ? restEndsAt : null
    const want = at && at > Date.now() && mode !== 'off' ? `${at}:${mode}` : ''
    if (want === held) return
    // The rest ran out with the app away: the alert may come a little late, and must still come.
    const ranOut = !want && heldAt <= Date.now() && AppState.currentState !== 'active' && !!session && mode !== 'off'
    held = want
    heldAt = want ? at! : 0
    if (ranOut) return
    then(async () => {
      await phoneNotifications.dismiss(REST_END_ID)
      if (!want || await phoneNotifications.permission() !== 'granted') return phoneNotifications.cancel(REST_END_ID)
      return phoneNotifications.schedule({ id: REST_END_ID, title: i18n.t('workouts.rest.label.over'), at: at!, opens: REST_OPENS, channel: restChannel(mode as 'vibrate' | 'sound') })
    })
  }
  // The same name again replaces the one before: this is how "+15 s" moves it.
  const again = () => { held = ''; sync() }
  // Opening the app answers it: the haptic speaks here. A late one still waiting goes too, or it
  // would arrive during the next set; a rest still running is set again.
  const answered = () => then(async () => {
    await phoneNotifications.cancel(REST_END_ID)
    await phoneNotifications.dismiss(REST_END_ID)
  })

  const stops = [
    useWorkoutSession.subscribe(sync),
    useRestAlert.subscribe(sync),
    usePermissionStore.subscribe((now, before) => { if (now.permission !== before.permission) again() }),
  ]
  const appState = AppState.addEventListener('change', (state) => { if (state === 'active') { answered(); again() } })
  i18n.on('languageChanged', again)
  // One left from before the app was closed. A kept rest is set again once it is read.
  answered()
  sync()

  return () => {
    stops.forEach((stop) => stop())
    appState.remove()
    i18n.off('languageChanged', again)
  }
}
