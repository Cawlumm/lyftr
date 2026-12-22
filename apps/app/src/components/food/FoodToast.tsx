import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { Toast } from '../ui'
import { AlertCircle, CheckCircle2, CloudOff } from '../ui/icons'
import { mealLabel } from '../nutrition/nutritionMeta'
import { useFoodNotice } from '../../lib/addFood'

// What was just done to the diary, with the way back.
export function FoodToast({ className, onUndone }: {
  className?: string
  /** The day on screen is read again: what was undone may have been added on another page. */
  onUndone?: () => void
}) {
  const { t } = useTranslation()
  const notice = useFoodNotice((s) => s.notice)
  const clear = useFoodNotice((s) => s.clear)
  const undo = useAsyncAction(async (run: () => Promise<void>) => { await run(); onUndone?.() }, t('food.add.undoFailed'))

  if (undo.error) return <Toast variant="error" icon={AlertCircle} title={undo.error} className={className} onDismiss={undo.reset} />
  if (!notice) return null
  const title = notice.kind === 'removed' ? t('food.add.removed', { name: notice.name })
    : notice.kind === 'saved' ? t('food.diary.entryUpdated')
      : notice.name ? t('food.add.added', { name: notice.name })
        : t('food.add.addedCount', { count: notice.count })
  return (
    <Toast
      key={notice.id}
      icon={notice.queued ? CloudOff : CheckCircle2}
      variant={notice.queued ? 'default' : 'success'}
      title={notice.queued ? t('outbox.queuedTitle') : title}
      description={notice.queued ? t('outbox.queuedDescription') : notice.meal ? mealLabel(notice.meal) : undefined}
      action={notice.undo ? { label: t('common.undo'), onPress: () => { void undo.run(notice.undo!) } } : undefined}
      onDismiss={clear}
      className={className}
    />
  )
}
