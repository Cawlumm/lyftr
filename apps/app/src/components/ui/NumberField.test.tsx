import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { NumberField } from './NumberField'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// The gym plate as it stands: the parent keeps the number only, so a separator just typed is not in it.
function Plate({ noKeyboard }: { noKeyboard: boolean }) {
  const [n, setN] = useState(0)
  return (
    <NumberField
      accessibilityLabel="Weight" noKeyboard={noKeyboard} value={n ? String(n) : ''} onChange={(next) => setN(Number(next) || 0)}
      className="" style={{}} placeholderColor="#000"
    />
  )
}

// A keyboard sends the whole field with each key.
const type = async (keys: string) => {
  for (const key of keys) await fireEvent.changeText(screen.getByLabelText('Weight'), screen.getByLabelText('Weight').props.value + key)
  return screen.getByLabelText('Weight').props.value
}

describe('a decimal typed on a keyboard stays a decimal', () => {
  it.each([[false, '62.5'], [false, '62,5'], [true, '62.5'], [true, '62,5']] as const)('noKeyboard %s, typing %s', async (noKeyboard, keys) => {
    await render(<Plate noKeyboard={noKeyboard} />)
    expect(await type(keys)).toBe('62.5')
  })

  it.each([false, true])('noKeyboard %s, a separator with nothing after it goes when the field is left', async (noKeyboard) => {
    await render(<Plate noKeyboard={noKeyboard} />)
    await type('62,')
    await fireEvent(screen.getByLabelText('Weight'), 'blur')
    expect(screen.getByLabelText('Weight').props.value).toBe('62')
  })
})
