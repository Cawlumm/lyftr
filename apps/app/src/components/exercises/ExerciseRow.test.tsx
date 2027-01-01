import { readFileSync } from 'fs'
import { join } from 'path'
import { render, screen } from '@testing-library/react-native'
import { i18n, type Exercise } from '@lyftr/shared'
import { ExerciseRow } from './ExerciseRow'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('expo-image', () => {
  const { View } = require('react-native')
  return { Image: (props: object) => <View {...props} /> }
})

const catalogue: { id: string; slug: string; name: string }[] = JSON.parse(readFileSync(join(__dirname, '../../../assets/exercises.json'), 'utf8')).exercises
const pushups = catalogue.find((e) => e.slug === 'pushups')!
const exercise = (o: Partial<Exercise> = {}): Exercise => ({
  id: 7, uid: pushups.id, name: pushups.name, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'body-only', description: '', image_url: '', ...o,
})
const open = (o: Partial<Exercise>) => render(<ExerciseRow exercise={exercise(o)} plates={{ bar: 45, plates: [45] } as never} pick={{ onPick: jest.fn(), onLook: jest.fn() }} />)
const sign = () => screen.queryByTestId('exercise-row-plays', { includeHiddenElements: true })

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('the play sign on a row to pick from', () => {
  it('is on the picture where a figure moves', async () => {
    await open({})
    expect(sign()).toBeTruthy()
  })

  it.each([
    ['with no figure, only the muscles it works', { uid: '11111111-2222-4333-8444-555555555555' }],
    ['of your own', { is_custom: true }],
  ])('is not on one %s', async (_, o) => {
    await open(o)
    expect(sign()).toBeNull()
    expect(screen.getByTestId('exercise-picker-look-7')).toBeTruthy()
  })
})
