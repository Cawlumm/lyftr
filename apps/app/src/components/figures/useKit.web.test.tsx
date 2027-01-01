import { act, render, screen } from '@testing-library/react-native'
import * as React from 'react'
import { Text } from 'react-native'

// The browser's one, by its full name: jest here resolves as on a phone.
const fresh = (fail: boolean) => {
  jest.resetModules()
  jest.doMock('react', () => React)
  jest.doMock('./loadKit.web', () => ({ loadKit: async () => { if (fail) throw new Error('offline'); return { figureFor: () => 'pushups' } } }))
  return (require('./useKit.web') as typeof import('./useKit.web')).useKit
}

it.each([[false, 'false true'], [true, 'false false']])('waits, then has the figures, or goes on without them (offline: %s)', async (fail, end) => {
  const useKit = fresh(fail)
  const Seen = () => { const s = useKit(); return <Text>{`${s.waiting} ${!!s.kit}`}</Text> }
  await render(<Seen />)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  expect(screen.getByText(end)).toBeTruthy()
})
