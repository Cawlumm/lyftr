import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type Exercise } from '@lyftr/shared'
import { useAuthStore } from '../../lib/lyftr'
import { HowTo } from './HowTo'

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const bench = {
  id: 1, name: 'Bench Press', muscle_group: 'chest', secondary_muscles: ['triceps'], category: 'strength', equipment: 'barbell', description: '',
  instructions: ['Lie back. Hold the bar wide.', 'Push up. (Tip: do not lock your elbows.)', 'Repeat for the recommended amount of repetitions.'],
} as unknown as Exercise

beforeEach(() => i18n.changeLanguage('en'))

it('folds steps to a sentence with the tip under its step, and names the muscles', async () => {
  await render(<HowTo exercise={bench} />)
  expect(screen.queryByText('Hold the bar wide.')).toBeNull()
  expect(screen.getByTestId('how-to-tip')).toHaveTextContent('Do not lock your elbows.')
  expect(screen.queryByText(/Repeat for/)).toBeNull()
  expect(screen.getByLabelText('Chest, also triceps')).toBeTruthy()
})

it('has its steps unfolded at the top of a page', async () => {
  await render(<HowTo exercise={bench} size="page" />)
  expect(screen.getByText('Hold the bar wide.')).toBeTruthy()
})

describe('a lift we wrote about', () => {
  const press = { ...bench, name: 'Leg Press', catalog_name: 'Leg Press' } as Exercise
  afterEach(() => act(async () => { useAuthStore.setState({ place: null }) }))

  it('shows our three lines, and the long text only when asked', async () => {
    await render(<HowTo exercise={press} />)
    expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
    expect(screen.queryByText('Lie back.')).toBeNull()
    await fireEvent.press(screen.getByText('More detail'))
    expect(screen.getByText('Lie back.')).toBeTruthy()
    expect(screen.getByText('Hold the bar wide.')).toBeTruthy()
    await fireEvent.press(screen.getByText('More detail'))
    expect(screen.queryByText('Lie back.')).toBeNull()
  })

  it('offers no long text where there is no server it came from, or none was written', async () => {
    const view = await render(<HowTo exercise={{ ...press, instructions: [] }} />)
    expect(screen.queryByText('More detail')).toBeNull()
    await act(async () => { useAuthStore.setState({ place: 'phone' }) })
    await view.rerender(<HowTo exercise={press} />)
    expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
    expect(screen.queryByText('More detail')).toBeNull()
  })
})

it('says so for a lift with no steps, and offers an own one a way to write them', async () => {
  await render(<HowTo exercise={{ ...bench, instructions: [], is_custom: true }} editable />)
  expect(screen.getByText('Nothing written down yet.')).toBeTruthy()
  expect(screen.getByText('Write a step')).toBeTruthy()
})
