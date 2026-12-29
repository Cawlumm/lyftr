import { useId, useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { Alert } from './Alert'
import { Field } from './Field'
import { PadFoot } from './Pad'
import { Sheet, SheetHead } from './Sheet'

/** One line or a note, changed in a sheet and handed over as it closes; only when it changed. */
export function TextSheet({ open, title, sub, value, required, multiline, onSave, onClose }: {
  open: boolean
  title: string
  sub?: string
  value: string
  /** Given for a text that may not be blank: what to say the first time it is closed so. */
  required?: string
  multiline?: boolean
  onSave: (text: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const [text, setText] = useState(value)
  const [blank, setBlank] = useState(false)
  const done = () => {
    const next = text.trim()
    // A second close leaves it as it was.
    if (required && !next && !blank) { setBlank(true); return }
    if (next !== value && (next || !required)) onSave(next)
    onClose()
  }
  return (
    <Sheet open={open} onClose={done} labelledBy={titleId}>
      {/* A note's return key makes a new line, so its way out is the button under it. */}
      <SheetHead title={title} sub={sub} titleId={titleId} onClose={multiline ? undefined : done} closeLabel={t('common.done')} />
      <View className="gap-3 px-[22px] pt-2">
        <Field
          accessibilityLabel={title}
          autoFocus
          value={text}
          onChangeText={(v) => { setBlank(false); setText(v) }}
          multiline={multiline}
          onSubmitEditing={multiline ? undefined : done}
          returnKeyType={multiline ? undefined : 'done'}
        />
        {blank ? <Alert variant="error" size="compact">{required}</Alert> : null}
      </View>
      {multiline ? <PadFoot title={t('common.save')} onPress={done} /> : null}
    </Sheet>
  )
}
