import { useReducer, useRef, type Ref } from 'react'
import { Platform, TextInput, type StyleProp, type TextInputInstance, type TextStyle } from 'react-native'
import { NO_KEYBOARD } from './Pad'
import { inMark } from './numberRule'
import { insertedInto, sanitizeNumericInput, useNumericText } from '@lyftr/shared'

interface Props {
  value: string
  /** Return false to refuse the keystroke: the field keeps what it showed, as a maxLength would. */
  onChange: (next: string) => unknown
  /** 'numeric' = integers only (reps); 'decimal' allows one decimal point (weight). */
  inputMode?: 'numeric' | 'decimal'
  /** Maximum digits after the decimal mark; omitted means no cap. */
  decimals?: number
  placeholder?: string
  disabled?: boolean
  accessibilityLabel?: string
  /** Select the whole value on focus, so typing replaces it. */
  selectOnFocus?: boolean
  /** The same without a selection: the first digit typed after entering replaces the value, wherever
   *  the caret landed. A deletion edits it as usual. */
  replaceOnType?: boolean
  className: string
  style: StyleProp<TextStyle>
  placeholderColor: string
  maxFontSizeMultiplier?: number
  inputRef?: Ref<TextInputInstance>
  /** Our own keys type into it: the focus brings no keyboard up (web touch). */
  noKeyboard?: boolean
  onFocus?: () => void
  /** What a tap on it does while it has the focus (startOver). */
  again?: object
  onSubmit?: () => void
}

// The gym plate's real field, for a keyboard or a screen reader: the plate brings the look. Partial
// entry is kept by useNumericText; the parent owns conversion and validation in onChange.
export function NumberField({
  value,
  onChange,
  inputMode = 'decimal',
  decimals,
  placeholder,
  disabled,
  accessibilityLabel,
  noKeyboard,
  onFocus,
  again,
  onSubmit,
  selectOnFocus = true,
  replaceOnType = false,
  className,
  style,
  placeholderColor,
  maxFontSizeMultiplier,
  inputRef,
}: Props) {
  const [text, setText] = useNumericText(value)
  // On our keys the parent holds the text. A keyboard that types into the field all the same (an iPad's)
  // leaves the parent with the number alone, and the separator just typed would be lost: 62,5 saved as 625.
  const halfTyped = text.includes('.') && !value.includes('.') && Number(text) === Number(value)
  // Either way it reads as the person writes it.
  const shown = inMark(noKeyboard && !halfTyped ? value : text)
  const [, resync] = useReducer((n: number) => n + 1, 0)
  // True from the moment the field is entered until the first change.
  const entered = useRef(false)
  return (
    <TextInput
      ref={inputRef}
      {...again}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      value={shown}
      editable={!disabled}
      placeholder={placeholder && inMark(placeholder)}
      placeholderTextColor={placeholderColor}
      {...(noKeyboard ? NO_KEYBOARD : { keyboardType: inputMode === 'numeric' ? 'number-pad' as const : 'decimal-pad' as const })}
      onSubmitEditing={onSubmit}
      // Left with nothing after the separator (OK leaves the field too): it goes, as on our own keys.
      onBlur={() => { if (/[.,]$/.test(text)) setText(text.slice(0, -1)) }}
      returnKeyType="done"
      // An amount is never something to autofill (web only; native autofill is unchanged).
      autoComplete={Platform.OS === 'web' ? 'off' : undefined}
      selectTextOnFocus={selectOnFocus}
      accessibilityLabel={accessibilityLabel}
      onFocus={() => { if (replaceOnType) entered.current = true; onFocus?.() }}
      onChangeText={(raw) => {
        const typed = entered.current ? insertedInto(shown, raw) : null
        entered.current = false
        const v = sanitizeNumericInput(typed ?? raw, inputMode, decimals)
        if (onChange(v) === false) {
          // Nothing in state moved, so nothing would re-render and the native field could
          // keep the refused digit; a render makes it show `text` again.
          resync()
          return
        }
        setText(v)
      }}
      className={className}
      style={style}
    />
  )
}
