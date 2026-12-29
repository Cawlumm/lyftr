import { useEffect, useRef } from 'react'
import { Platform, Pressable, Text, View, type ViewInstance } from 'react-native'
import { sanitizeNumericInput } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { FormField } from './FormPage'
import { Label } from './Typography'
import { decimalMark } from './numberLine'
import { useOwnKeys, usePadState, usePadText, type ScreenPad } from './Pad'
import { interactive } from './interaction'

const MOST = 100000

// A number among a form's fields: typed on the page's pad, or in a real field where there is a
// keyboard or a screen reader.
export function NumberBox({ pad, id, name, label, value, onChange, required }: {
  pad: ScreenPad
  id: string
  /** What it is, inside "Next, protein". */
  name: string
  label: string
  /** Canonical, '' for none. */
  value: string
  onChange: (next: string) => void
  required?: boolean
}) {
  const { colors, accent } = useTheme()
  const own = useOwnKeys()
    const at = usePadState(pad, (s) => s.at === id)
  const typed = usePadText(pad, id, value)
  const box = useRef<ViewInstance>(null)
  pad.register(id, { rule: { mode: 'decimal', max: MOST }, value, name, set: onChange, view: () => box.current })
  useEffect(() => () => pad.forget(id), [pad, id])
  if (Platform.OS === 'web' || !own) {
    return (
      <FormField
        label={label}
        required={required}
        inputMode={own ? 'none' : 'decimal'}
        value={value}
        onFocus={() => pad.open(id)}
        onSubmitEditing={() => pad.submit()}
        onChangeText={(v) => onChange(sanitizeNumericInput(v, 'decimal', 1))}
      />
    )
  }
  const text = (typed ?? value).replace('.', decimalMark())
  return (
    <View ref={box} collapsable={false} className="gap-1.5">
      <Label color="primary">{label}</Label>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text }}
        onPress={() => pad.open(id)}
        className={`min-h-[52px] flex-row items-center rounded-2xl bg-surface-raised px-4 ${interactive('hover:opacity-80')}`}
        style={{ borderWidth: at ? 2 : 1, borderColor: at ? colors.teal : colors.border }}
      >
        <Text className="font-sans text-base text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>{text}</Text>
        {at ? <View style={{ width: 2, height: 20, marginLeft: 1, backgroundColor: accent }} /> : null}
      </Pressable>
    </View>
  )
}
