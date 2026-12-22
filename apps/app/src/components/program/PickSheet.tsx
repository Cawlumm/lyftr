import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { apiErrorMessage, useTranslation } from '@lyftr/shared'
import { Alert, AppText, Sheet, SheetHead, interactive } from '../ui'

export interface Pickable {
  key: string
  title: string
  sub?: string
  onPress: () => void
}

/** A list to take one from, read when it opens. */
export function PickSheet({ open, title, load, empty, failed, onClose }: {
  open: boolean
  title: string
  load: () => Promise<Pickable[]>
  /** What to say when there is nothing to take. */
  empty: string
  failed: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const { height } = useWindowDimensions()
  const [items, setItems] = useState<Pickable[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    load().then(setItems, (cause) => setError(apiErrorMessage(cause, failed)))
    // Read once for each opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, t])

  return (
    <Sheet open={open} onClose={onClose} labelledBy={titleId} width="sm">
      <SheetHead title={title} titleId={titleId} onClose={onClose} />
      <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerClassName="px-[22px]">
        {error ? <Alert variant="error" size="compact" className="mb-3">{error}</Alert> : null}
        {items && !items.length ? <AppText variant="body" color="secondary">{empty}</AppText> : null}
        <View>
          {(items ?? []).map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              onPress={() => { item.onPress(); onClose() }}
              className={`min-h-14 justify-center py-2 active:opacity-60 ${interactive('hover:opacity-70', { inset: true })}`}
            >
              <AppText variant="bodySemibold">{item.title}</AppText>
              {item.sub ? <AppText variant="caption">{item.sub}</AppText> : null}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  )
}
