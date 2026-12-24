import { EXERCISE_FILTER_MUSCLES } from '@lyftr/shared'
import { BODY_PARTS, offeredParts, partFilter, partOf } from './words'

describe('body parts', () => {
  it('hold every muscle of the filter once', () => {
    const all = BODY_PARTS.flatMap((p) => [...p.muscles] as string[])
    expect(new Set(all).size).toBe(all.length)
    for (const m of EXERCISE_FILTER_MUSCLES) expect(all).toContain(m)
  })

  it('are found from a list or from one of their muscles', () => {
    expect(partOf(partFilter(BODY_PARTS[1]))?.value).toBe('back')
    expect(partOf('lats')?.value).toBe('back')
    expect(partOf(null)).toBeUndefined()
  })

  it('offers only single muscles to a server that takes no list', () => {
    expect(offeredParts(false).map((p) => p.value)).toEqual(['chest', 'core'])
    expect(offeredParts(true)).toHaveLength(6)
  })
})
