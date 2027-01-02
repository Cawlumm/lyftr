import { fireEvent, render, screen } from '@testing-library/react-native'
import { SegmentedControl } from './SegmentedControl'

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
] as const

describe('SegmentedControl', () => {
  it('a part of Pro says so, and asks for it instead of being picked', async () => {
    const [pick, pro] = [jest.fn(), jest.fn()]
    await render(<SegmentedControl options={[options[0], { ...options[1], pro: true }]} value="a" onChange={pick} onPro={pro} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Beta, Pro' }))
    expect(pro).toHaveBeenCalledTimes(1)
    expect(pick).not.toHaveBeenCalled()
  })

  it('renders every option label', async () => {
    await render(<SegmentedControl options={options} value="a" onChange={() => {}} />)
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('Beta')).toBeTruthy()
  })

  it('fires onChange with the value when an inactive option is pressed', async () => {
    const onChange = jest.fn()
    await render(<SegmentedControl options={options} value="a" onChange={onChange} />)
    await fireEvent.press(screen.getByText('Beta'))
    expect(onChange).toHaveBeenCalledWith('b')
  })

  it('does not fire onChange when the already-active option is pressed', async () => {
    const onChange = jest.fn()
    await render(<SegmentedControl options={options} value="a" onChange={onChange} />)
    await fireEvent.press(screen.getByText('Alpha'))
    expect(onChange).not.toHaveBeenCalled()
  })

  // Android drew a picked middle segment with square corners when the fill came and went with the class list.
  it('keeps every segment\'s fill in place, and only shows the picked one', async () => {
    const fills = () => screen.getAllByTestId('segment-fill', { includeHiddenElements: true })
    const view = await render(<SegmentedControl options={options} value="a" onChange={() => {}} />)
    const looks = () => fills().map((f) => [f.props.className, f.props.style.opacity])
    expect(looks()).toEqual([['absolute inset-0 rounded-full bg-cta', 1], ['absolute inset-0 rounded-full bg-cta', 0]])
    await view.rerender(<SegmentedControl options={options} value="b" onChange={() => {}} />)
    expect(looks()).toEqual([['absolute inset-0 rounded-full bg-cta', 0], ['absolute inset-0 rounded-full bg-cta', 1]])
  })
})
