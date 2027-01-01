// The account the phone's data is kept in step with. Null with the phone switch off and on a build
// that names no hosted service, so whatever offers it is absent then (docs/guides/sync.md).
import { hostedUrl, phoneData, refreshServerInfo, useAuthStore, useBests, useLastSets, useSettingsStore, useTrainingHistory, useUsualFood } from './lyftr'
import { noteHistoryChange } from './historyChanges'
import { isForeground } from './outboxTriggers'
import { tellReceived } from './received'
import { storage } from './storage'

/** What the app has read of the phone's data is read again. */
export function reread() {
  noteHistoryChange()
  useLastSets.getState().changed()
  useBests.getState().changed()
  useUsualFood.getState().forget()
  useTrainingHistory.getState().reset()
}

const onReceived = (kinds: Set<string>) => {
  if (kinds.has('settings')) void useSettingsStore.getState().reread()
  if (kinds.size > 1 || !kinds.has('settings')) reread()
  tellReceived()
}

export const phoneAccount = phoneData && hostedUrl
  ? phoneData.account({
    storage, url: hostedUrl, isForeground, onReceived,
    inUse: () => useAuthStore.getState().place === 'phone',
  })
  : null

// The screens ask whoever answers for what it can do, and the phone's answer on photos is the service's.
phoneAccount?.use.subscribe((now, before) => {
  if (now.photosOn !== before.photosOn) void refreshServerInfo()
})
