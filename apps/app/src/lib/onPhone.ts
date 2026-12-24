import { PHONE_OWNER, useTranslation } from '@lyftr/shared'
import { useAuthStore } from './lyftr'
import { serverHost } from './pendingUploads'

/** The person's data lives on the phone: there is no server to name, sign in to or upload to. */
export const useOnPhone = () => useAuthStore((s) => s.place === 'phone')

/** What is said of anything not saved yet: waiting for a server, or on the phone for its database. */
export function useQueuedWords() {
  const { t } = useTranslation()
  const phone = useOnPhone()
  return {
    title: phone ? t('outbox.notSaved') : t('outbox.queuedTitle'),
    description: phone ? t('outbox.notSavedDescription') : t('outbox.queuedDescription'),
    badge: phone ? t('outbox.notSaved') : t('outbox.notUploaded'),
    sendNow: phone ? t('outbox.saveNow') : t('outbox.uploadNow'),
    stillWaiting: phone ? t('outbox.stillNotSaved') : t('outbox.stillOffline'),
    deleteMessage: (name: string) => (phone ? t('outbox.neverSaved', { name }) : t('outbox.deleteMessage', { name })),
    finished: phone ? t('workouts.finished.notSaved') : t('workouts.finished.onPhone'),
    weighIn: phone ? t('outbox.notSaved') : t('weight.page.waits'),
    weighInSub: phone ? t('outbox.notSavedDescription') : t('weight.page.waitsSub'),
    /** Changes to a program or a workout: `page` is the page's own line, which speaks of signal. */
    editsWaiting: (page: string, atRisk: boolean) => (phone
      ? t(atRisk ? 'outbox.editsAtRisk' : 'outbox.editsNotSaved')
      : atRisk ? t('common.edits.unsaved') : page),
    editRefusedNoAnswer: phone ? t('outbox.editRefused') : t('common.edits.signal'),
    /** An entry of another owner than the one signed in: the phone's is no server. */
    elsewhere: (url: string) => (url === PHONE_OWNER.server_url
      ? { badge: t('outbox.onPhone'), why: t('outbox.waitsForPhone') }
      : { badge: t('outbox.otherServer'), why: t('outbox.willUploadTo', { host: serverHost(url) }) }),
  }
}
