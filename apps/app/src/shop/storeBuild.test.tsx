import { render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require('react-native')
  return { Redirect: ({ href }: { href: string }) => <Text>{`redirect:${href}`}</Text> }
})
jest.mock('../components/goals', () => ({}))
jest.mock('../components/fit', () => ({}))
jest.mock('../lib/lyftr', () => ({ client: {}, useAuthStore: {}, useServerStore: {} }))

// What a module is in a build where __DEV__ is false.
function released<T>(load: () => T): T {
  const g = globalThis as { __DEV__?: boolean }
  const was = g.__DEV__
  g.__DEV__ = false
  try {
    let mod: T | undefined
    jest.isolateModules(() => { mod = load() })
    return mod!
  } finally {
    g.__DEV__ = was
  }
}

it('has no shop in a release build', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  expect(released(() => require('.') as typeof import('.')).shop).toBeNull()
})

it('has no try page in a release build', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Route = released(() => require('../../app/try').default as () => React.ReactElement)
  await render(<Route />)
  expect(screen.getByText('redirect:/')).toBeTruthy()
})

it('has "Change this week" in a release build', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  expect(released(() => require('./fit') as typeof import('./fit')).fit).not.toBeNull()
})

it('has no goal plans in a release build', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  expect(released(() => require('./goals') as typeof import('./goals')).goals).toBeNull()
  for (const route of ['goal', 'goal-start', 'goal-session', 'goal-things']) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Route = released(() => require(`../../app/${route}`).default as () => React.ReactElement)
    const view = await render(<Route />)
    expect(screen.getByText('redirect:/')).toBeTruthy()
    await view.unmount()
  }
})

it('opens the goal plans in a test build made with the switch, with nothing to buy', () => {
  process.env.EXPO_PUBLIC_TRY_GOALS = '1'
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(released(() => require('./goals') as typeof import('./goals')).goals).not.toBeNull()
  } finally {
    delete process.env.EXPO_PUBLIC_TRY_GOALS
  }
})
