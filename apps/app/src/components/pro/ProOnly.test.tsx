import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

let mockShown = false
let mockClosed: true | undefined
jest.mock('../../shop/warmPro', () => ({ useWarmPro: jest.fn() }))
jest.mock('../../shop', () => ({ useAccess: () => ({ shop: mockShown, pro: null, record: null, closed: mockClosed }) }))
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text: T } = require('react-native')
  return { Redirect: ({ href }: { href: string }) => <T>{`redirect:${href}`}</T> }
})

import { ProOnly } from './ProOnly'

it.each([[false, 'redirect:/'], [true, 'the plan']])('lets a Pro page be reached only where it is offered (%s)', async (shown, seen) => {
  mockShown = shown
  await render(<ProOnly><Text>the plan</Text></ProOnly>)
  expect(screen.getByText(seen)).toBeTruthy()
})

it.each([['begun', true, 'the plan'], ['not begun', false, 'redirect:/'], ['still read', null, null]])('with the shop closed, a page of what was %s', async (_, begun, seen) => {
  mockShown = false
  mockClosed = true
  await render(<ProOnly useBegun={() => begun}><Text>the plan</Text></ProOnly>)
  if (seen) expect(screen.getByText(seen)).toBeTruthy()
  else expect(screen.toJSON()).toBeNull()
})
