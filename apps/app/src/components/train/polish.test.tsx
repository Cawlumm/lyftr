import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type Program, type UserSettings } from '@lyftr/shared'
import { ART, DISCS, SLEEVE_PLATES, WIDE } from '../progress/liftArt'
import { RACK_COLOURS, RACK_PLATE } from '../dashboard/rackArt'
import { pastDay } from '../exercises/words'
import { LiftThing } from './LiftThing'
import { legendName } from './MonthView'
import { Round } from './Round'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const hidden = { includeHiddenElements: true }

it('keeps cream for a new best: no kind of day, exercise or peg wears it', () => {
  const cream = [ART.discBest, require('../../../assets/gym/set-cream.webp')]
  for (const art of [...DISCS, ...SLEEVE_PLATES, ...WIDE]) expect(cream).not.toContain(art)
  expect(DISCS).toHaveLength(4)
  expect(new Set(DISCS).size).toBe(4)
  expect(RACK_COLOURS).not.toContain('cream')
  expect(Object.keys(RACK_PLATE.image)).not.toContain('cream')
})

it('draws a day not trained yet as an empty place, with no plate', async () => {
  const exercises = [{ sets: [] }]
  const program = {
    days: [{ id: 1, name: 'Push', exercises }, { id: 2, name: 'Pull', exercises }, { id: 3, name: 'Legs', exercises }],
    done_day_ids: [1],
  } as unknown as Program
  const view = await render(<Round program={program} picked={2} next={2} onPick={jest.fn()} />)
  expect(screen.getAllByTestId('empty-place-next', hidden)).toHaveLength(1)
  expect(screen.getAllByTestId('empty-place', hidden)).toHaveLength(1)
  // One picture: the day that was trained.
  expect(JSON.stringify(view.toJSON()).match(/"source"/g)).toHaveLength(1)
})

it('draws no bare bar for a bodyweight lift whose sets ask for different reps', async () => {
  const show = (reps: number) => render(<LiftThing equipment="body-only" lbs={0} reps={reps} unit="lbs" settings={{} as UserSettings} heaviest={0} />)
  const none = await show(0)
  expect(JSON.stringify(none.toJSON())).not.toMatch(/"source"|LinearGradient/)
  none.unmount()
  const some = await show(8)
  expect(JSON.stringify(some.toJSON()).match(/"source"/g)).toHaveLength(8)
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
