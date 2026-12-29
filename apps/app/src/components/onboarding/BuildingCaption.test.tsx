import { render, screen } from '@testing-library/react-native'

let mockReduced = false
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))

import { BuildingCaption } from './BuildingCaption'

const live = () => screen.queryAllByText(/./, { includeHiddenElements: true }).filter((n) => n.props.accessibilityLiveRegion === 'polite')

describe('BuildingCaption', () => {
  beforeEach(() => {
    mockReduced = false
  })

  it('shows its text in one polite live region', async () => {
    await render(<BuildingCaption text="Choosing your weekly split" />)
    expect(screen.getByText('Choosing your weekly split')).toBeTruthy()
    expect(live()).toHaveLength(1)
  })

  it('announces only the current caption: the outgoing one is a hidden picture', async () => {
    const view = await render(<BuildingCaption text="One" />)
    await view.rerender(<BuildingCaption text="Two" />)
    expect(live()).toHaveLength(1)
    expect(screen.getByText('Two').props.accessibilityLiveRegion).toBe('polite')
    const prev = screen.getByTestId('building-caption-prev', { includeHiddenElements: true })
    expect(prev.props['aria-hidden']).toBe(true)
    expect(screen.queryByText('One')).toBeNull()
  })

  it('keeps a fixed two-line box and clamps long text to two lines', async () => {
    await render(<BuildingCaption text="A very long day name · An exercise with a very long name too" />)
    expect(screen.getByText(/A very long/).props.numberOfLines).toBe(2)
    const box = screen.getByTestId('building-caption')
    expect(box.props.style.height).toBeGreaterThanOrEqual(44)
  })

  it('changes text without moving under reduced motion', async () => {
    mockReduced = true
    const view = await render(<BuildingCaption text="One" />)
    await view.rerender(<BuildingCaption text="Two" />)
    expect(screen.getByText('Two')).toBeTruthy()
  })
})
