import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { ART, DISCS, SLEEVE_PLATES, WIDE } from '../progress/liftArt'
import { RACK_COLOURS, RACK_PLATE } from '../dashboard/rackArt'
import { pastDay } from '../exercises/words'
import { legendName } from './MonthView'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

it('keeps cream for a new best: no kind of day, exercise or peg wears it', () => {
  const cream = [ART.discBest, require('../../../assets/gym/set-cream.webp')]
  for (const art of [...DISCS, ...SLEEVE_PLATES, ...WIDE]) expect(cream).not.toContain(art)
  expect(DISCS).toHaveLength(4)
  expect(new Set(DISCS).size).toBe(4)
  expect(RACK_COLOURS).not.toContain('cream')
  expect(Object.keys(RACK_PLATE.image)).not.toContain('cream')
})

it('names a day in full in the legend, one name for an A and a B', () => {
  expect(['Run and core', 'Full Body', 'Push A', 'Push B'].map(legendName)).toEqual(['Run and core', 'Full Body', 'Push', 'Push'])
})

it('takes no capital for today in the middle of a line', () => {
  const t = ((key: string) => i18n.t(key as never)) as never
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  expect(pastDay(today, t)).toBe('Today')
  expect(pastDay(today, t, true)).toBe('today')
})
