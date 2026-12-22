import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { ServerDisclosure } from './ServerDisclosure'
import { useServerStore } from '../../lib/lyftr'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  useTranslation: () => ({
    t: (k: string, o?: { host?: string }) => (o?.host ? `${k}:${o.host}` : k),
  }),
}))

const initial = useServerStore.getState()
const setNative = (extra: Record<string, unknown> = {}) =>
  useServerStore.setState({ cloudOffered: false, defaultServerUrl: '', serverUrl: '', choice: 'self', isHydrated: true, ...extra })
const Body = () => <Text>inner</Text>

afterEach(() => {
  useServerStore.setState(initial, true)
})

describe('ServerDisclosure (native)', () => {
  it('auto-opens with no hosted address and no saved URL', async () => {
    setNative()
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    expect(screen.getByText('inner')).toBeTruthy()
    expect(screen.getByRole('button').props.accessibilityState).toEqual({ expanded: true })
  })

  it('stays closed with a saved URL and toggles open and shut', async () => {
    setNative({ serverUrl: 'https://gym.example.com' })
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    const trigger = screen.getByRole('button')
    expect(trigger.props.accessibilityState).toEqual({ expanded: false })
    expect(screen.queryByText('inner')).toBeNull()
    expect(screen.getByText('gym.example.com')).toBeTruthy()
    await fireEvent.press(trigger)
    expect(screen.getByText('inner')).toBeTruthy()
    expect(screen.getByRole('button').props.accessibilityState).toEqual({ expanded: true })
    await fireEvent.press(screen.getByRole('button'))
    expect(screen.queryByText('inner')).toBeNull()
  })

  it('required mode shows the content with no trigger', async () => {
    setNative({ cloudOffered: true, defaultServerUrl: 'https://cloud.example.com', serverUrl: 'https://cloud.example.com', choice: 'self' })
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('inner')).toBeTruthy()
  })

  it('never renders the hosted address', async () => {
    setNative({ cloudOffered: true, defaultServerUrl: 'https://cloud.example.com', serverUrl: 'https://cloud.example.com', choice: 'cloud' })
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    expect(screen.queryByText('cloud.example.com', { exact: false })).toBeNull()
    expect(screen.getByText('server.disclosure.label')).toBeTruthy()
  })

  it('stays open once opened, even when the state would close it', async () => {
    setNative()
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    await act(async () => {
      useServerStore.setState({ serverUrl: 'https://gym.example.com' })
    })
    expect(screen.getByText('inner')).toBeTruthy()
  })

  it('does not auto-open before hydration, then does', async () => {
    setNative({ isHydrated: false })
    await render(<ServerDisclosure><Body /></ServerDisclosure>)
    expect(screen.queryByText('inner')).toBeNull()
    await act(async () => {
      useServerStore.setState({ isHydrated: true })
    })
    expect(screen.getByText('inner')).toBeTruthy()
  })
})
