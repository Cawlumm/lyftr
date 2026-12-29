import { useSyncExternalStore } from 'react'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { apiErrorMessage, useTranslation, type EditFailure } from '@lyftr/shared'
import { Alert, AppText, interactive, linkProps } from '../ui'
import { ChevronRight } from '../ui/icons'
import { editQueues } from '../../lib/lyftr'
import { useQueuedWords } from '../../lib/onPhone'
import { useTheme } from '../../theme/useTheme'
import { TextLink } from './TextLink'

// What a change that did not (or not yet) reach the server says, on the page it was made on and, for
// one refused while that page was not open, on Train.

function useFailureText() {
  const { t } = useTranslation()
  const words = useQueuedWords()
  return (failure: EditFailure) => {
    if (!failure.edit) return apiErrorMessage(failure, t('common.saveFailed'))
    return failure.edit === 'signal' ? words.editRefusedNoAnswer : t(`common.edits.${failure.edit}`)
  }
}

/** The page's own lines: what was refused, and what still waits. */
export function EditBanners({ edits, waiting }: {
  edits: { failure: EditFailure | null; waiting: boolean; saving: boolean; unsaved: boolean; retry: () => void; dismiss: () => void; discard: () => void }
  /** Says that changes wait, in the page's words. */
  waiting: string
}) {
  const { t } = useTranslation()
  const say = useFailureText()
  const words = useQueuedWords()
  return (
    <>
      {edits.saving ? <AppText variant="caption" role="status" className="mb-2">{t('common.edits.saving')}</AppText> : null}
      {edits.failure ? (
        <View className="mb-3">
          <Alert variant="error" size="compact">{say(edits.failure)}</Alert>
          <View className="flex-row justify-end">
            {edits.failure.edit === 'unsure'
              ? <TextLink title={t('common.tryAgain')} onPress={edits.retry} />
              : <TextLink title={t('common.close')} onPress={edits.dismiss} />}
          </View>
        </View>
      ) : null}
      {edits.waiting ? (
        <View className="mb-3">
          <Alert variant="warning" size="compact">{words.editsWaiting(waiting, edits.unsaved)}</Alert>
          <View className="flex-row flex-wrap justify-end gap-x-5">
            <TextLink title={t('common.edits.discard')} onPress={edits.discard} />
            <TextLink title={t('common.tryAgain')} onPress={edits.retry} />
          </View>
        </View>
      ) : null}
    </>
  )
}

const pageOf = (kind: string, id: number) => `/${kind === 'program' ? 'programs' : 'workouts'}/${id}`

/** Changes refused with no page open, each a way to the program or workout it was made on. */
export function EditNotices() {
  const { t } = useTranslation()
  const say = useFailureText()
  const { colors } = useTheme()
  const refused = useSyncExternalStore(editQueues.subscribe, editQueues.refused, editQueues.refused)
  if (!refused.length) return null
  return (
    <View className="mb-2 gap-1">
      {refused.map((r) => {
        const href = pageOf(r.kind, r.id)
        return (
          <Pressable
            key={`${r.kind}:${r.id}`}
            {...linkProps(href, () => router.push(href as Href))}
            accessibilityLabel={`${t('common.edits.refused', { name: r.name })}, ${say(r.failure)}`}
            className={`min-h-11 flex-row items-center gap-2 rounded-2xl bg-surface-muted px-4 py-2 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
          >
            <View className="min-w-0 flex-1">
              <AppText variant="bodySemibold">{t('common.edits.refused', { name: r.name })}</AppText>
              <AppText variant="caption">{say(r.failure)}</AppText>
            </View>
            <ChevronRight size={17} color={colors.txMuted} />
          </Pressable>
        )
      })}
    </View>
  )
}
