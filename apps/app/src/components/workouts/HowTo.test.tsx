import { Platform } from 'react-native'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type Exercise } from '@lyftr/shared'
import { HowTo } from './HowTo'
import { HowToCard } from './HowToCard'

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const bench = {
  id: 1, name: 'Bench Press', muscle_group: 'chest', secondary_muscles: ['triceps'], category: 'strength', equipment: 'barbell', description: '',
  instructions: ['Lie back. Hold the bar wide.', 'Push up. (Tip: do not lock your elbows.)', 'Repeat for the recommended amount of repetitions.'],
} as unknown as Exercise

beforeEach(() => i18n.changeLanguage('en'))
afterEach(() => jest.restoreAllMocks())
// The catalogue's own steps are for the web alone.
const onWeb = () => jest.replaceProperty(Platform, 'OS', 'web')

it('folds steps to a sentence with the tip under its step, and names the muscles', async () => {
  onWeb()
  await render(<HowTo exercise={bench} />)
  expect(screen.queryByText('Hold the bar wide.')).toBeNull()
  expect(screen.getByTestId('how-to-tip')).toHaveTextContent('Do not lock your elbows.')
  expect(screen.queryByText(/Repeat for/)).toBeNull()
  expect(screen.getByLabelText('Chest, also triceps')).toBeTruthy()
})

it('has its steps unfolded at the top of a page', async () => {
  onWeb()
  await render(<HowTo exercise={bench} size="page" />)
  expect(screen.getByText('Hold the bar wide.')).toBeTruthy()
})

describe('a lift we wrote about', () => {
  const press = { ...bench, name: 'Leg Press', catalog_name: 'Leg Press' } as Exercise

  it('shows our three lines, and the long text only when asked', async () => {
    onWeb()
    await render(<HowTo exercise={press} />)
    expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
    expect(screen.queryByText('Lie back.')).toBeNull()
    await fireEvent.press(screen.getByText('More detail'))
    expect(screen.getByText('Lie back.')).toBeTruthy()
    expect(screen.getByText('Hold the bar wide.')).toBeTruthy()
    await fireEvent.press(screen.getByText('More detail'))
    expect(screen.queryByText('Lie back.')).toBeNull()
  })

  it('offers no long text on a phone, or where none was written', async () => {
    const web = onWeb()
    const view = await render(<HowTo exercise={{ ...press, instructions: [] }} />)
    expect(screen.queryByText('More detail')).toBeNull()
    web.restore()
    await view.rerender(<HowTo exercise={press} />)
    expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
    expect(screen.queryByText('More detail')).toBeNull()
  })
})

it.each(['page', 'workout'] as const)('shows nothing of the catalogue\'s steps on a phone, and no empty part for them (%s)', async (size) => {
  await render(<HowTo exercise={bench} size={size} editable />)
  expect(screen.queryByTestId('how-to-step')).toBeNull()
  expect(screen.queryByText(/Lie back|No instructions|Nothing written/)).toBeNull()
  expect(screen.getByLabelText('Chest, also triceps')).toBeTruthy()
})

it('draws no How to card for it on a phone, and one for our own lines and for own steps', async () => {
  const view = await render(<HowToCard exercise={bench} initiallyOpen started={false} />)
  expect(screen.toJSON()).toBeNull()
  await view.rerender(<HowToCard exercise={{ ...bench, is_custom: true }} initiallyOpen started={false} />)
  expect(screen.getByTestId('how-to')).toBeTruthy()
  await view.rerender(<HowToCard exercise={{ ...bench, name: 'Leg Press' }} initiallyOpen started={false} />)
  expect(screen.getByTestId('how-to')).toBeTruthy()
})

it('says so for a lift with no steps, and offers an own one a way to write them', async () => {
  await render(<HowTo exercise={{ ...bench, instructions: [], is_custom: true }} editable />)
  expect(screen.getByText('Nothing written down yet.')).toBeTruthy()
  expect(screen.getByText('Write a step')).toBeTruthy()
})
