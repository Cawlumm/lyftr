import { Component, type ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { PageLoad } from './PageLoad.web'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const listeners: Record<string, () => void> = {}
const reload = jest.fn()
const page = { onLine: false }
beforeAll(async () => {
  await i18n.changeLanguage('en')
  Object.assign(global.window, {
    location: { reload },
    addEventListener: (name: string, f: () => void) => { listeners[name] = f },
    removeEventListener: (name: string) => { delete listeners[name] },
  })
  Object.defineProperty(global, 'navigator', { value: page, configurable: true })
})
beforeEach(() => { reload.mockClear(); page.onLine = false; jest.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { jest.restoreAllMocks() })

const Broken = ({ message }: { message: string }): ReactNode => { throw new Error(message) }

it('a page that could not be fetched says so, and is asked for again once there is a network', async () => {
  await render(<PageLoad><Broken message="Loading module http://localhost/_expo/static/js/web/index-1.js failed." /></PageLoad>)
  expect(screen.getByText("This page didn't load")).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  expect(reload).not.toHaveBeenCalled()
  page.onLine = true
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  expect(reload).toHaveBeenCalledTimes(1)
  await act(async () => { listeners.online() })
  expect(reload).toHaveBeenCalledTimes(2)
})

it('leaves any other error alone', async () => {
  const said: string[] = []
  class Outer extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false }
    static getDerivedStateFromError() { return { failed: true } }
    componentDidCatch(e: Error) { said.push(e.message) }
    render() { return this.state.failed ? null : this.props.children }
  }
  await render(<Outer><PageLoad><Broken message="x is not a function" /></PageLoad></Outer>)
  expect(said).toEqual(['x is not a function'])
})
