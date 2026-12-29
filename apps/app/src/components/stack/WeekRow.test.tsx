import { StyleSheet } from 'react-native'
import { render, screen } from '@testing-library/react-native'
import { WeekRow } from './WeekRow'

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../ui/icons', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native')
  return { Moon: () => <View testID="moon" /> }
})

const days = ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => ({ day, how: 'none' as const, groups: [] as number[] }))
const moons = () => screen.queryAllByTestId('moon', { includeHiddenElements: true }).length

it.each([
  ['nothing has been trained yet', undefined, 0],
  ['the first workout was on the first of them', '2026-12-21', 1],
  ['training began before the week', '', 2],
])('counts the days of rest once %s', async (_when, since, count) => {
  await render(<WeekRow days={days} today="2026-12-23" since={since} />)
  expect(moons()).toBe(count)
})

it('a workout finished since: its plate waits out of sight, then lies there', async () => {
  const week = [{ ...days[0], how: 'done' as const, groups: [3], colour: 2 }, ...days.slice(1)]
  const view = await render(<WeekRow days={week} today="2026-12-23" arriving={{ day: '2026-12-21', falls: false }} />)
  const plate = () => screen.getByTestId('plate-dropping', { includeHiddenElements: true })
  expect(plate()).toBeTruthy()
  expect(StyleSheet.flatten(plate().children.at(-1) && (plate().children.at(-1) as unknown as { props: { style: object } }).props.style)).toMatchObject({ opacity: 0 })
  await view.rerender(<WeekRow days={week} today="2026-12-23" />)
  expect(screen.queryByTestId('plate-dropping')).toBeNull()
})
