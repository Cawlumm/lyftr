import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
let mockInfo: { data_import?: boolean } | null = { data_import: true }
jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: () => mockInfo }))
jest.mock('../../lib/pickImportFile', () => ({ pickImportFile: jest.fn() }))

import type { ImportPreview } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { pickImportFile } from '../../lib/pickImportFile'
import { useImportDraft } from '../../stores/importDraft'
import { ImportSection } from './ImportSection'

const pick = pickImportFile as jest.Mock
const preview = jest.spyOn(client.importAPI, 'preview')
const file = () => ({ part: { uri: 'x' }, name: 'sets.csv', size: 10, dispose: jest.fn() })

beforeEach(() => { mockInfo = { data_import: true }; useImportDraft.getState().clear() })
afterEach(() => { preview.mockReset(); pick.mockReset(); mockPush.mockClear() })

describe('ImportSection', () => {
  it('is hidden when the server does not advertise data_import', async () => {
    mockInfo = {}
    await render(<ImportSection />)
    expect(screen.queryByRole('button', { name: 'Choose the file' })).toBeNull()
  })

  it('keeps the draft and opens the review page after a good preview', async () => {
    const f = file()
    pick.mockResolvedValue(f)
    preview.mockResolvedValue({ workouts: 2 } as ImportPreview)
    await render(<ImportSection />)
    await fireEvent.press(screen.getByRole('button', { name: 'Choose the file' }))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/settings/import'))
    expect(useImportDraft.getState().file).toBe(f)
  })

  it('says nothing when the picker is cancelled', async () => {
    pick.mockResolvedValue(null)
    await render(<ImportSection />)
    await fireEvent.press(screen.getByRole('button', { name: 'Choose the file' }))
    await waitFor(() => expect(pick).toHaveBeenCalled())
    expect(preview).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('shows a preview failure under the row, disposes the file and stays on the page', async () => {
    const f = file()
    pick.mockResolvedValue(f)
    preview.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: {} } })
    await render(<ImportSection />)
    await fireEvent.press(screen.getByRole('button', { name: 'Choose the file' }))
    await waitFor(() => expect(screen.getByText("Couldn't read that file. Try again.")).toBeTruthy())
    expect(f.dispose).toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(useImportDraft.getState().file).toBeNull()
  })
})
