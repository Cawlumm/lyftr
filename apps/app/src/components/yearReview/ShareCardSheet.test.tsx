import { Platform } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { YearReview } from '@lyftr/shared'
import { ShareCardSheet } from './ShareCardSheet'
import * as shareImage from './shareImage'

jest.mock('./shareImage', () => ({
  prepareCardImage: jest.fn(),
  shareCardImage: jest.fn(),
  saveCardImage: jest.fn(),
  canShareImageFiles: jest.fn(),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
// The platform Switch has no role in the test renderer; the rest of Toggle (haptic, theme) is not under test.
jest.mock('../ui/Toggle', () => {
  const { Pressable } = jest.requireActual('react-native')
  return {
    Toggle: ({ value, onValueChange, accessibilityLabel }: { value: boolean; onValueChange: (v: boolean) => void; accessibilityLabel?: string }) => (
      <Pressable accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value }} onPress={() => onValueChange(!value)} />
    ),
  }
})
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock('react-native/Libraries/Modal/Modal', () => ({
  __esModule: true,
  default: (p: { visible?: boolean; children?: unknown }) => (p.visible ? p.children : null),
}))

const mocked = shareImage as jest.Mocked<typeof shareImage>
const IMAGE = { uri: 'file:///tmp/card.png' } as never

const review = {
  year: 2026, workouts: 142, duration_seconds: 424800, volume_lbs: 1284500, weeks: [], months: [], weekdays: [], hours: [],
  top_exercises: [], muscles: [], records: { count: 0, top: [] },
} as unknown as YearReview

const sheet = (over: Partial<Parameters<typeof ShareCardSheet>[0]> = {}) => (
  <ShareCardSheet open onClose={jest.fn()} kind="total" review={review} name="Alex" weightUnit="lbs" {...over} />
)

const os = Platform.OS
afterEach(() => {
  Platform.OS = os
  jest.clearAllMocks()
})

beforeEach(() => {
  mocked.prepareCardImage.mockResolvedValue(IMAGE)
  mocked.shareCardImage.mockResolvedValue()
  mocked.saveCardImage.mockResolvedValue()
  mocked.canShareImageFiles.mockReturnValue(true)
})

describe('ShareCardSheet', () => {
  it('labels the preview for assistive tech', async () => {
    Platform.OS = 'android'
    await render(sheet())
    expect(screen.getByLabelText('Preview of the Total lifted card')).toBeTruthy()
  })

  it('offers only Share on native, and hands the captured image to the OS', async () => {
    Platform.OS = 'android'
    await render(sheet())
    expect(screen.queryByText('Save image')).toBeNull()
    await fireEvent.press(screen.getByText('Share…'))
    expect(mocked.prepareCardImage).toHaveBeenCalledWith(expect.anything(), { year: 2026, kind: 'total' })
    expect(mocked.shareCardImage).toHaveBeenCalledWith(IMAGE, { dialogTitle: 'Share this card' })
  })

  it('on iOS closes the sheet first and presents the OS sheet once it is gone', async () => {
    Platform.OS = 'ios'
    const onClose = jest.fn()
    await render(sheet({ onClose }))
    await fireEvent.press(screen.getByText('Share…'))
    expect(onClose).toHaveBeenCalled()
    expect(mocked.shareCardImage).not.toHaveBeenCalled()
  })

  it('offers Save and Share on web when files can be shared', async () => {
    Platform.OS = 'web'
    await render(sheet())
    await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
    await fireEvent.press(screen.getByText('Save image'))
    expect(mocked.saveCardImage).toHaveBeenCalledWith(IMAGE, expect.anything())
    await fireEvent.press(screen.getByText('Share…'))
    expect(mocked.shareCardImage).toHaveBeenCalled()
  })

  it('offers only Save on a browser that cannot share files', async () => {
    Platform.OS = 'web'
    mocked.canShareImageFiles.mockReturnValue(false)
    await render(sheet())
    expect(screen.getByText('Save image')).toBeTruthy()
    expect(screen.queryByText('Share…')).toBeNull()
  })

  it('says where it failed, inside the sheet', async () => {
    Platform.OS = 'android'
    mocked.prepareCardImage.mockRejectedValue(new Error('boom'))
    await render(sheet())
    await fireEvent.press(screen.getByText('Share…'))
    expect(await screen.findByText("Couldn't create the image.")).toBeTruthy()
    expect(screen.getByText('Share…')).toBeTruthy()
  })

  it('lets the name be switched off, and hides the switch when there is no name', async () => {
    Platform.OS = 'android'
    const { rerender } = await render(sheet({ kind: 'summary' }))
    expect(screen.getByRole('switch', { name: 'Show my name', checked: true })).toBeTruthy()
    await fireEvent.press(screen.getByRole('switch', { name: 'Show my name' }))
    expect(screen.getByRole('switch', { name: 'Show my name', checked: false })).toBeTruthy()
    await rerender(sheet({ kind: 'summary', name: null }))
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('offers the name switch only on cards that draw a name', async () => {
    Platform.OS = 'android'
    await render(sheet({ kind: 'total' }))
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
