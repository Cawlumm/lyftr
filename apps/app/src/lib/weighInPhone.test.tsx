import '../testing/phoneSwitchOn'
// The same asking with no server: the phone's own database answers the look at the day.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { daysAgoStr, i18n, todayStr, type Backend } from '@lyftr/shared'
import { createPhone } from '@lyftr/shared/src/phone/client'
import { catalogue } from '../../../../packages/shared/src/phone/testing/catalogue'
import { nodeSource } from '../../../../packages/shared/src/phone/testing/nodeDriver'
import { tempDir } from '../../../../packages/shared/src/phone/testing/temp'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore } from './lyftr'
import { QuickWeighInSheet } from '../components/dashboard/QuickWeighInSheet'

let mockBackend: (hooks: { onHistoryChanged: () => void }) => Backend
jest.mock('../phone', () => ({ phone: { find: async () => null, rest: async () => {}, backend: (hooks: never) => mockBackend(hooks), info: {} } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
let mockPick = ''
jest.mock('../components/ui/DateInput', () => ({
  DateInput: ({ onChange }: { onChange: (day: string) => void }) => {
    const { Text } = require('react-native')
    return <Text onPress={() => onChange(mockPick)}>pick the day</Text>
  },
}))

const temp = tempDir()
const taken = daysAgoStr(9)
const settle = () => act(async () => { await new Promise((next) => setTimeout(next, 20)) })
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle() }

beforeAll(async () => {
  const phone = createPhone({ source: nodeSource(temp('weigh.db')), catalogue: () => catalogue, version: '1' })
  await phone.start()
  mockBackend = phone.backend
  await i18n.changeLanguage('en')
  useServerStore.getState().enterPhone()
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true, place: 'phone' })
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'lbs' } }))
})

const sheet = async () => {
  await render(<QuickWeighInSheet open lastValue={180} onClose={jest.fn()} onSuccess={jest.fn()} onQueued={jest.fn()} />)
  await settle()
}
const held = async () => (await client.weightAPI.list({ limit: 10 })).map((l) => [l.logged_on, l.weight])

it('asks before a day the phone holds is taken over, and keeps one a day', async () => {
  await client.weightAPI.log({ weight: 190, logged_on: taken, logged_at: `${taken}T12:00:00.000Z` })
  await sheet()
  mockPick = taken
  await press(/^Today,/)
  await fireEvent.press(screen.getByText('pick the day'))
  await press('Save')
  expect(screen.getByText('That day already has a weigh-in')).toBeTruthy()
  expect(await held()).toEqual([[taken, 190]])
  await press('Use the new one')
  expect(await held()).toEqual([[taken, 180]])
  expect(useLogOutbox.getState().entries).toHaveLength(0)
})

it('saves a free day at once', async () => {
  await sheet()
  await press('Save')
  expect(await held()).toEqual([[todayStr(), 180], [taken, 180]])
})
