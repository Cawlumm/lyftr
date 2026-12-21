import { furthestPhase, stageToPlates } from './buildingStage'

describe('stageToPlates', () => {
  it('shows an empty bar while the split is chosen', () => {
    expect(stageToPlates('split')).toEqual({ large: false, small: false })
  })
  it('puts the large plates on while matching', () => {
    expect(stageToPlates('match')).toEqual({ large: true, small: false })
  })
  it('adds the small plates on save and keeps all of them when done', () => {
    expect(stageToPlates('save')).toEqual({ large: true, small: true })
    expect(stageToPlates('done')).toEqual({ large: true, small: true })
  })
})

describe('furthestPhase', () => {
  it('never goes back, so a retry keeps the plates on', () => {
    expect(furthestPhase('match', 'split')).toBe('match')
    expect(furthestPhase('split', 'save')).toBe('save')
    expect(furthestPhase('save', 'save')).toBe('save')
  })
})
