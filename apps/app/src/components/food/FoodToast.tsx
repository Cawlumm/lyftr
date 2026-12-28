import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { Toast } from '../ui'
import { AlertCircle, CheckCircle2, CloudOff } from '../ui/icons'
import { mealLabel } from '../nutrition/nutritionMeta'
import { useFoodNotice } from '../../lib/addFood'
import { useQueuedWords } from '../../lib/onPhone'

// Past this a notice is about a moment the person has left.
const FRESH_MS = 15_000

// What was just done to the diary, with the way back.
export function FoodToast({ className }: { className?: string }) {
  const { t } = useTranslation()
  const words = useQueuedWords()
  const notice = useFoodNotice((s) => s.notice)
  const clear = useFoodNotice((s) => s.clear)
  const undo = useAsyncAction(async (run: () => Promise<void>) => { await run(); useFoodNotice.getState().touch() }, t('food.add.undoFailed'))

  if (undo.error) return <Toast variant="error" icon={AlertCircle} title={undo.error} className={className} onDismiss={undo.reset} />
  if (!notice || Date.now() - notice.at > FRESH_MS) return null
  const title = notice.kind === 'stays' ? t('food.add.undoFailed')
    : notice.kind === 'removed' ? t('food.add.removed', { name: notice.name })
    : notice.kind === 'saved' ? t('food.diary.entryUpdated')
      : notice.name ? t('food.add.added', { name: notice.name })
        : t('food.add.addedCount', { count: notice.count })
  return (
    <Toast
      key={notice.id}
      icon={notice.kind === 'stays' ? AlertCircle : notice.queued ? CloudOff : CheckCircle2}
      variant={notice.kind === 'stays' ? 'error' : notice.queued ? 'default' : 'success'}
      title={notice.queued ? words.title : title}
      description={notice.refused ? t('food.add.refused', { count: notice.refused })
        : notice.queued ? words.description : notice.meal ? mealLabel(notice.meal) : undefined}
      action={notice.undo ? { label: t('common.undo'), onPress: () => { void undo.run(notice.undo!) } } : undefined}
      onDismiss={clear}
      className={className}
    />
  )
}
