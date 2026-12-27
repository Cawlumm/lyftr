import { render } from '@testing-library/react-native'
import { ShareCard } from './ShareCard'
import type { YearReview } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

// en-US: the catalog language the test runner initialises with.
const review: YearReview = {
  year: 2026,
  min_workouts: 10,
  eligible: true,
  workouts: 142,
  duration_seconds: 424800,
  volume_lbs: 1284500,
  sets: 2210,
  reps: 17400,
  best_week_streak: 11,
  active_weeks: 44,
  weeks: Array.from({ length: 53 }, (_, i) => i % 5),
  months: Array.from({ length: 12 }, (_, i) => ({ workouts: i + 1, volume_lbs: 80000 + i * 5000 })),
  weekdays: [34, 22, 28, 20, 18, 14, 6],
  hours: Array.from({ length: 24 }, (_, h) => (h === 18 ? 40 : 1)),
  top_exercises: [{ exercise_id: 1, name: 'Bench Press', workouts: 96, sets: 1410 }],
  muscles: [{ muscle: 'chest', sets: 690 }, { muscle: 'lats', sets: 400 }],
  records: { count: 23, top: [{ exercise_id: 2, name: 'Squat', before_lbs: 225, best_lbs: 275, gain_lbs: 50 }] },
}
// A field the server never sends and the card must never read.
const withBodyWeight = { ...review, body_weight_lbs: 987.6 } as YearReview

// react-native-svg keeps a Text's words in its TSpan's `content` prop, which getByText cannot see.
type Node = { type: string; props?: { content?: string | null }; children?: Node[] | null }
const collect = (n: Node | Node[] | null, out: string[] = []): string[] => {
  if (!n) return out
  if (Array.isArray(n)) return n.reduce((acc, c) => collect(c, acc), out)
  if (typeof n.props?.content === 'string') out.push(n.props.content)
  return collect(n.children ?? null, out)
}
const draw = async (r: YearReview, name: string | null, unit: 'lbs' | 'kg' = 'lbs') => {
  const { toJSON } = await render(<ShareCard review={r} name={name} weightUnit={unit} />)
  return collect(toJSON() as Node)
}

const FOOTER = 'Tracked with Lyftr · github.com/Cawlumm/lyftr'

describe('ShareCard', () => {
  it('draws the year with the footer and no body weight', async () => {
    const text = await draw(withBodyWeight, 'Alex')
    expect(text).toContain(FOOTER)
    expect(text).toContain('142')
    expect(text).toContain('workouts')
    expect(text).toContain('Most done: Bench Press')
    expect(text.join(' ')).not.toMatch(/987/)
  })

  it('shows weights in the chosen unit', async () => {
    expect(await draw(review, null, 'kg')).toContain('582,640 kg lifted')
    expect(await draw(review, null, 'lbs')).toContain('1.28M lb lifted')
  })

  it('counts reps for a bodyweight-only year instead of 0 lb', async () => {
    const text = await draw({ ...review, volume_lbs: 0, reps: 342 }, null)
    expect(text).toContain('342 reps')
    expect(text.join(' ')).not.toMatch(/\b0 lb/)
  })

  it('names the user only when given a name', async () => {
    expect(await draw(review, 'Alex')).toContain("Alex's 2026")
    const anon = await draw(review, null)
    expect(anon.join(' ')).not.toMatch(/Alex/)
    expect(anon).toContain('2026')
  })

  it('survives a year with nothing in it', async () => {
    const empty: YearReview = { ...review, workouts: 0, duration_seconds: 0, volume_lbs: 0, weeks: [], months: [], weekdays: [], hours: [], top_exercises: [], muscles: [] }
    expect(await draw(empty, null)).toContain(FOOTER)
  })
})
