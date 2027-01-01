import { PHONE_OWNER, type Translate } from '@lyftr/shared'
import type { QueuedWords } from './onPhone'

// The phone's side of useQueuedWords. Metro takes the `.web.ts` beside it on the web, which has no
// phone way.
export function phoneQueuedWords(t: Translate): Omit<QueuedWords, 'elsewhere'> {
  return {
    title: t('outbox.notSaved'),
    description: t('outbox.notSavedDescription'),
    badge: t('outbox.notSaved'),
    sendNow: t('outbox.saveNow'),
    stillWaiting: t('outbox.stillNotSaved'),
    deleteMessage: (name) => t('outbox.neverSaved', { name }),
    finished: t('workouts.finished.notSaved'),
    weighIn: t('outbox.notSaved'),
    weighInSub: t('outbox.notSavedDescription'),
    editsWaiting: (_page, atRisk) => t(atRisk ? 'outbox.editsAtRisk' : 'outbox.editsNotSaved'),
    editRefusedNoAnswer: t('outbox.editRefused'),
    photoPending: t('outbox.photoPending'),
    photoFailed: t('outbox.photoFailed'),
    photoNotSaved: t('outbox.photoNotSaved'),
    photoNotUp: t('outbox.photoNotUp'),
    photoMissing: t('outbox.photoMissing'),
  }
}

/** An entry of the phone's, seen from another owner: the phone is no server. Null for a server's. */
export function phoneElsewhere(t: Translate, url: string): { badge: string; why: string } | null {
  return url === PHONE_OWNER.server_url ? { badge: t('outbox.onPhone'), why: t('outbox.waitsForPhone') } : null
}
