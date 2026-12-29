import { useTranslation, type Translate } from '@lyftr/shared'
import { useAuthStore } from './lyftr'
import { serverHost } from './pendingUploads'
import { phoneElsewhere, phoneQueuedWords } from './phoneQueuedWords'

/** The person's data lives on the phone: there is no server to name, sign in to or upload to. */
export const useOnPhone = () => useAuthStore((s) => s.place === 'phone')

export interface QueuedWords {
  title: string
  description: string
  badge: string
  sendNow: string
  stillWaiting: string
  deleteMessage: (name: string) => string
  finished: string
  weighIn: string
  weighInSub: string
  /** Changes to a program or a workout: `page` is the page's own line, which speaks of signal. */
  editsWaiting: (page: string, atRisk: boolean) => string
  editRefusedNoAnswer: string
  /** An entry of another owner than the one signed in. */
  elsewhere: (url: string) => { badge: string; why: string }
}

const serverWords = (t: Translate): QueuedWords => ({
  title: t('outbox.queuedTitle'),
  description: t('outbox.queuedDescription'),
  badge: t('outbox.notUploaded'),
  sendNow: t('outbox.uploadNow'),
  stillWaiting: t('outbox.stillOffline'),
  deleteMessage: (name) => t('outbox.deleteMessage', { name }),
  finished: t('workouts.finished.onPhone'),
  weighIn: t('weight.page.waits'),
  weighInSub: t('weight.page.waitsSub'),
  editsWaiting: (page, atRisk) => (atRisk ? t('common.edits.unsaved') : page),
  editRefusedNoAnswer: t('common.edits.signal'),
  elsewhere: (url) => phoneElsewhere(t, url) ?? { badge: t('outbox.otherServer'), why: t('outbox.willUploadTo', { host: serverHost(url) }) },
})

/** What is said of anything not saved yet: waiting for a server, or on the phone for its database. */
export function useQueuedWords(): QueuedWords {
  const { t } = useTranslation()
  const phone = useOnPhone()
  const words = serverWords(t)
  return phone ? { ...words, ...phoneQueuedWords(t) } : words
}
