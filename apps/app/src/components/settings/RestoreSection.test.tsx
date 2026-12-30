import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockInfo: { account_restore?: boolean } | null = null
jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: () => mockInfo }))
jest.mock('../../lib/pickImportFile', () => ({ pickImportFile: jest.fn() }))

import { client } from '../../lib/lyftr'
import { pickImportFile } from '../../lib/pickImportFile'
import { RestoreSection } from './RestoreSection'

const pick = pickImportFile as jest.Mock
const send = jest.spyOn(client.restoreAPI, 'run')
const none = { added: 0, unchanged: 0, deleted: 0, refused: 0, zeroed: 0 }

beforeEach(() => {
  mockInfo = { account_restore: true }
  pick.mockResolvedValue({ part: {}, name: 'lyftr-export.json', size: 10, body: async () => '{}', dispose: jest.fn() })
})
afterEach(() => { send.mockReset(); pick.mockReset() })

const choose = async () => {
  await render(<RestoreSection />)
  await fireEvent.press(screen.getByText('Choose an export (JSON)'))
  await screen.findByText('lyftr-export.json')
}

it('is absent on a server that does not say it can', async () => {
  mockInfo = {}
  await render(<RestoreSection />)
  expect(screen.queryByText('Put an export back')).toBeNull()
})

it('says what will happen before anything is sent', async () => {
  await choose()
  expect(screen.getByText(/Nothing you logged is overwritten, and photos are not in the file/)).toBeTruthy()
  expect(send).not.toHaveBeenCalled()
})

it('sends once however often it is pressed, then says what became of each kind', async () => {
  let finish: (v: never) => void = () => {}
  send.mockReturnValue(new Promise((r) => { finish = r }))
  await choose()
  const button = screen.getByRole('button', { name: 'Put it back' })
  // Both before the button can show that it is busy.
  await act(async () => {
    button.props.onClick({ stopPropagation: () => {} })
    button.props.onClick({ stopPropagation: () => {} })
  })
  expect(send).toHaveBeenCalledTimes(1)
  finish({
    counts: { workouts: { ...none, added: 12, unchanged: 3 }, weight_logs: { ...none, refused: 1 } },
    refusals: [{ kind: 'weight_logs', name: '2026-12-01', reason: 'day_taken' }], created_exercises: 0, settings: 'kept',
  } as never)
  await screen.findByText('Your export is back.')
  expect(screen.getByText('12 added · 3 already here')).toBeTruthy()
  expect(screen.getByText('That day already has a weigh-in, which stays.')).toBeTruthy()
  expect(screen.getByText('2026-12-01')).toBeTruthy()
})

it('never shows silence as success, and keeps the file to send again', async () => {
  send.mockRejectedValue({ isAxiosError: true, code: 'ECONNABORTED' })
  await choose()
  await fireEvent.press(screen.getByText('Put it back'))
  await screen.findByText(/we don't know if it finished/)
  expect(screen.queryByText('Your export is back.')).toBeNull()
  await waitFor(() => expect(screen.getByText('Put it back')).toBeTruthy())
})
