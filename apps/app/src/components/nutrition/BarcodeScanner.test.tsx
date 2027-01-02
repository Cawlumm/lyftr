import { Linking } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n } from '@lyftr/shared'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { BarcodeScanner } from './BarcodeScanner'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View, SafeAreaProvider: View }
})

let mockPermission: object | null = null
const mockAsk = jest.fn(async () => {})
jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [mockPermission, mockAsk, jest.fn(async () => {})] }))

const open = async () => {
  const p = { onResult: jest.fn(), onType: jest.fn(), onClose: jest.fn() }
  await render(<BarcodeScanner {...p} />)
  return p
}
beforeEach(async () => { jest.clearAllMocks(); await i18n.changeLanguage('en') })

// Apple, Human Interface Guidelines, Privacy, "Pre-alert screens": one button, which opens the system's
// alert, and no way to leave without seeing it.
it.each([null, { granted: false, canAskAgain: true, status: 'undetermined' }])('before the system has asked there is one button, and it leads to the question', async (permission) => {
  mockPermission = permission
  await open()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
  expect(mockAsk).toHaveBeenCalled()
})

it('asks once however often it is tapped, and when the question itself fails there is a way on', async () => {
  mockPermission = { granted: false, canAskAgain: true, status: 'undetermined' }
  let fail = (_: Error) => {}
  mockAsk.mockImplementationOnce(() => new Promise((_, no) => { fail = no }))
  await open()
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
  expect(mockAsk).toHaveBeenCalledTimes(1)
  await act(async () => fail(new Error('no camera')))
  for (const name of ['Continue', 'Type the number instead', 'Close scanner']) expect(screen.getByRole('button', { name })).toBeTruthy()
})

it('after a no the number can be typed, the settings opened and the page closed', async () => {
  mockPermission = { granted: false, canAskAgain: false, status: 'denied' }
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue()
  const p = await open()
  await fireEvent.press(screen.getByRole('button', { name: 'Type the number instead' }))
  expect(p.onType).toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }))
  expect(settings).toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Close scanner' }))
  expect(p.onClose).toHaveBeenCalled()
})

it('after one no on Android it can be asked again, or left', async () => {
  mockPermission = { granted: false, canAskAgain: true, status: 'denied' }
  await open()
  for (const name of ['Continue', 'Type the number instead', 'Close scanner']) expect(screen.getByRole('button', { name })).toBeTruthy()
})
