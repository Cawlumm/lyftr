import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: View,
  }
})
let mockInfo: { account_restore?: boolean } | null = null
jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: () => mockInfo }))
jest.mock('../../lib/saveExport', () => ({ saveExport: jest.fn() }))

import { client } from '../../lib/lyftr'
import { saveExport } from '../../lib/saveExport'
import DataScreen from '../../../app/(tabs)/settings/data'

const download = jest.spyOn(client.exportAPI, 'download')
const save = saveExport as jest.Mock

afterEach(() => { download.mockReset(); save.mockReset(); mockInfo = null })

describe('Import & export screen, export half', () => {
  it('fetches the JSON export and hands it to the saver as a dated .json file', async () => {
    download.mockResolvedValue('{"schema_version":1}')
    save.mockResolvedValue(undefined)
    await render(<DataScreen />)
    await fireEvent.press(screen.getByText('Export everything (JSON)'))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(download).toHaveBeenCalledWith('json')
    expect(save).toHaveBeenCalledWith(
      { text: '{"schema_version":1}', fileName: expect.stringMatching(/^lyftr-export-\d{4}-\d{2}-\d{2}\.json$/), mimeType: 'application/json' },
      expect.objectContaining({ dialogTitle: expect.any(String) }),
    )
  })

  it('exports workouts as CSV', async () => {
    download.mockResolvedValue('Date,Workout Name\n')
    save.mockResolvedValue(undefined)
    await render(<DataScreen />)
    await fireEvent.press(screen.getByText('Export workouts (CSV)'))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(download).toHaveBeenCalledWith('csv')
    expect(save.mock.calls[0][0]).toMatchObject({ mimeType: 'text/csv', fileName: expect.stringMatching(/\.csv$/) })
  })

  it('says exercise photos are not included', async () => {
    await render(<DataScreen />)
    expect(screen.getByText(/Exercise photos are not included\./)).toBeTruthy()
  })

  it('speaks of putting back only where the server can', async () => {
    const { unmount } = await render(<DataScreen />)
    expect(screen.getByText('Export data')).toBeTruthy()
    expect(screen.queryByText(/put it back below/)).toBeNull()
    await unmount()
    mockInfo = { account_restore: true }
    await render(<DataScreen />)
    expect(screen.getByText('Export or put back')).toBeTruthy()
    expect(screen.getByText(/put it back below/)).toBeTruthy()
  })

  it('shows the failure inline and lets the person try again', async () => {
    download.mockRejectedValueOnce({ isAxiosError: true, response: { status: 400, data: {} } }).mockResolvedValueOnce('{}')
    save.mockResolvedValue(undefined)
    await render(<DataScreen />)
    await fireEvent.press(screen.getByText('Export everything (JSON)'))
    await waitFor(() => expect(screen.getByText("Couldn't export your data. Try again.")).toBeTruthy())
    expect(save).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByText('Export everything (JSON)'))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(screen.queryByText("Couldn't export your data. Try again.")).toBeNull()
  })

  it('ignores a second tap while an export is running', async () => {
    let finish: (v: string) => void = () => {}
    download.mockReturnValue(new Promise<string>((r) => { finish = r }))
    save.mockResolvedValue(undefined)
    await render(<DataScreen />)
    await fireEvent.press(screen.getByText('Export everything (JSON)'))
    await fireEvent.press(screen.getByText('Export workouts (CSV)'))
    expect(download).toHaveBeenCalledTimes(1)
    finish('{}')
    await waitFor(() => expect(save).toHaveBeenCalled())
  })
})
