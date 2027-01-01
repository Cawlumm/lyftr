import { AppState } from 'react-native'
import { i18n, restAlertInForce, unitKnown, type RemoteAction } from '@lyftr/shared'
import { createActivitySync, snapshotFormat, unitToShow, type ActivityNative } from '@lyftr/shared/src/activity'
import { WorkoutActivity } from '../../modules/workout-activity'
import { useSettingsStore, useWorkoutSession } from './lyftr'
import { useRestAlert } from './restAlert'

// Shows the running workout on the lock screen and in the Dynamic Island, and takes in what was
// pressed there. All of the rule is in @lyftr/shared (createActivitySync); this file only says
// when to run it. docs/guides/live-activity.md.
//
// Returns the way to stop, or null where there is no native half (Expo Go, Android, iOS 16).
export function startWorkoutActivity(): (() => void) | null {
  const module = WorkoutActivity
  if (!module?.isSupported()) return null

  const native: ActivityNative = {
    readActions: async () => {
      const parsed: unknown = JSON.parse(await module.readActions())
      return Array.isArray(parsed) ? (parsed as RemoteAction[]) : []
    },
    publish: async (snapshot, ackedSeq) => {
      // A press landed while this was on its way: take it in too.
      if (await module.publish(JSON.stringify(snapshot), ackedSeq)) void glue.sync()
    },
    end: () => module.end(),
    shownUnit: () => module.shownUnit(),
  }
  const glue = createActivitySync({
    store: useWorkoutSession,
    native,
    format: (kept) => {
      const settings = useSettingsStore.getState()
      const known = unitKnown(settings)
      // Left out until the person's choice has been read from the phone: native keeps its own.
      const alert = useRestAlert.getState()
      return snapshotFormat({ t: i18n.t.bind(i18n), unit: unitToShow(known, settings.settings.weight_unit, kept), unitKnown: known, prefs: settings.settings, restAlert: alert.modeKnown ? restAlertInForce(alert) : undefined })
    },
    // Numbers being typed are shown together, a second later: nobody sees the lock screen meanwhile.
    settleMs: 1000,
  })

  const sync = () => void glue.sync()
  // Coming to the front takes in what was pressed while away; leaving shows the latest at once.
  const appState = AppState.addEventListener('change', sync)
  const pressed = module.addListener('onRemoteAction', sync)
  // The words and the unit are part of the picture.
  const settings = useSettingsStore.subscribe(sync)
  // So is what the phone does when the rest ends: "Off" takes a waiting alert away at once.
  const restAlert = useRestAlert.subscribe((state, prev) => { if (restAlertInForce(state) !== restAlertInForce(prev) || state.modeKnown !== prev.modeKnown) sync() })
  i18n.on('languageChanged', sync)
  sync()

  return () => {
    appState.remove()
    pressed.remove()
    settings()
    restAlert()
    i18n.off('languageChanged', sync)
    glue.stop()
  }
}
