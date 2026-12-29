import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { ChartTooltip } from '../ui/ChartTooltip.web'

// The web layer over the line: mouse and keys reach the same points a finger does. It draws DOM
// elements with bare text, which the native test renderer refuses, so the plain one is used and the
// layer's own handlers are called.
jest.mock('../ui/AnchoredOverlay.web', () => ({ AnchoredOverlay: () => null }))
jest.mock('../ui/Typography', () => ({ AppText: () => null }))
jest.mock('../ui/overlay', () => ({ swallowEscapeKeyup: () => {} }))

const points = [{ x: 8, y: 80 }, { x: 150, y: 60 }, { x: 290, y: 20 }]
let tree: ReactTestRenderer
const onSelect = jest.fn()
const onPick = jest.fn()

beforeEach(async () => {
  onSelect.mockReset()
  onPick.mockReset()
  await act(async () => {
    tree = create(<ChartTooltip label="How it moved" points={points} width={300} height={160} selected={null} onSelect={onSelect} onPick={onPick} describe={(i) => [`point ${i}`]} />)
  })
})
afterEach(async () => { await act(async () => tree.unmount()) })

const layer = () => tree.root.find((n) => n.props.role === 'img').props
const box = { getBoundingClientRect: () => ({ left: 0, top: 0 }) }
const at = (clientX: number) => ({ clientX, clientY: 40, currentTarget: box, pointerType: 'mouse', stopPropagation: () => {} })
const key = async (k: string) => { await act(async () => layer().onKeyDown({ key: k, preventDefault: () => {} })) }

it('the mouse shows the nearest point and a click pins it', async () => {
  await act(async () => layer().onPointerMove(at(140)))
  expect(onSelect).toHaveBeenLastCalledWith(1)
  await act(async () => layer().onClick(at(298)))
  expect(onPick).toHaveBeenLastCalledWith(2)
})

it('the keys step through them and Enter pins', async () => {
  expect(layer().tabIndex).toBe(0)
  await key('Home')
  expect(onSelect).toHaveBeenLastCalledWith(0)
  await key('End')
  expect(onSelect).toHaveBeenLastCalledWith(2)
  await key('Enter')
  expect(onPick).toHaveBeenCalledWith(2)
})

it('lists every point for a screen reader, in order', () => {
  expect(tree.root.findAllByType('li' as never).map((li) => li.props.children)).toEqual(['point 0', 'point 1', 'point 2'])
})

it('with no tooltip, says the session the keys are on', async () => {
  // The layer listens for Escape on the page.
  Object.assign(globalThis, { document: { addEventListener: () => {}, removeEventListener: () => {} } })
  await act(async () => tree.update(<ChartTooltip label="How it moved" points={points} width={300} height={160} selected={1} onSelect={onSelect} describe={(i) => [`point ${i}`]} tooltip={false} />))
  expect(tree.root.find((n) => n.props.role === 'status').props.children).toBe('point 1')
  await act(async () => tree.update(<></>))
  delete (globalThis as { document?: unknown }).document
})
