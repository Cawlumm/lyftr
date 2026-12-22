import { useReducer, useRef, type Ref } from 'react'
import { Platform, TextInput, type StyleProp, type TextInputInstance, type TextStyle } from 'react-native'
import { WEB_REQUIRED } from './interaction'
import { useTheme } from '../../theme/useTheme'
import { insertedInto, sanitizeNumericInput, useNumericText } from '@lyftr/shared'

interface Props {
  value: string
  /** Return false to refuse the keystroke: the field keeps what it showed, as a maxLength would. */
  onChange: (next: string) => unknown
  /** 'numeric' = integers only (reps); 'decimal' allows one decimal point (weight). */
  inputMode?: 'numeric' | 'decimal'
  placeholder?: string
  disabled?: boolean
  accessibilityLabel?: string
  /** iOS: id of an InputAccessoryView (e.g. KEYBOARD_DONE_ID) to show a Done bar. */
  inputAccessoryViewID?: string
  /** Must be filled: aria-required on web. */
  required?: boolean
  /** Select the whole value on focus, so typing replaces it. */
  selectOnFocus?: boolean
  /** The same without a selection: the first digit typed after entering replaces the value, wherever
   *  the caret landed. A deletion edits it as usual. */
  replaceOnType?: boolean
  /** A field that is not in a StepperTile (the gym plate) brings its own look. */
  className?: string
  style?: StyleProp<TextStyle>
  placeholderColor?: string
  maxFontSizeMultiplier?: number
  inputRef?: Ref<TextInputInstance>
}

// Mirrors web ui/NumberField: borderless big-number field for the inside of a
// StepperTile (the tile is the visual container). Robust partial-entry typing via
// useNumericText; the parent owns conversion/validation in onChange.
export function NumberField({
  value,
  onChange,
  inputMode = 'decimal',
  placeholder = '0',
  disabled = false,
  accessibilityLabel,
  inputAccessoryViewID,
  required = false,
  selectOnFocus = true,
  replaceOnType = false,
  className,
  style,
  placeholderColor,
  maxFontSizeMultiplier,
  inputRef,
}: Props) {
  const { colors } = useTheme()
  const [text, setText] = useNumericText(value)
  const [, resync] = useReducer((n: number) => n + 1, 0)
  // True from the moment the field is entered until the first change.
  const entered = useRef(false)
  return (
    <TextInput
      ref={inputRef}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      value={text}
      editable={!disabled}
      placeholder={placeholder}
      placeholderTextColor={placeholderColor ?? colors.txMuted}
      keyboardType={inputMode === 'numeric' ? 'number-pad' : 'decimal-pad'}
      returnKeyType="done"
      // An amount is never something to autofill (web only; native autofill is unchanged).
      autoComplete={Platform.OS === 'web' ? 'off' : undefined}
      selectTextOnFocus={selectOnFocus}
      accessibilityLabel={accessibilityLabel}
      inputAccessoryViewID={inputAccessoryViewID}
      {...(required ? WEB_REQUIRED : {})}
      onFocus={replaceOnType ? () => { entered.current = true } : undefined}
      onChangeText={(raw) => {
        const typed = entered.current ? insertedInto(text, raw) : null
        entered.current = false
        const v = sanitizeNumericInput(typed ?? raw, inputMode)
        if (onChange(v) === false) {
          // Nothing in state moved, so nothing would re-render and the native field could
          // keep the refused digit; a render makes it show `text` again.
          resync()
          return
        }
        setText(v)
      }}
      // tabular-nums keeps the value from jittering as digits change (web parity).
      className={className ?? `w-full rounded-xl py-1 text-center font-display-heavy text-3xl text-tx-primary ${disabled ? 'opacity-40' : ''}`}
      style={style ?? { fontVariant: ['tabular-nums'] }}
    />
  )
}
