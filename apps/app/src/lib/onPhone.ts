import { useTranslation } from '@lyftr/shared'
import { useAuthStore } from './lyftr'

/** The person's data lives on the phone: there is no server to name, sign in to or upload to. */
export const useOnPhone = () => useAuthStore((s) => s.place === 'phone')

/** What an entry still in the outbox is called: waiting for a server, or on the phone not saved yet. */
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
  }
}
