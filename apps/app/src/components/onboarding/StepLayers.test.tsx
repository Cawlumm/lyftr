import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { act, render, screen } from '@testing-library/react-native'
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: false }) }))

import { StepLayers } from './StepLayers'

const mounts: string[] = []
function Step({ name }: { name: string }) {
  const [at] = useState(() => `${name} ${mounts.length}`)
  useEffect(() => {
    mounts.push(name)
  }, [name])
  return <Text>{at}</Text>
}
const flow = (id: string, order: number, chrome = true) => (
  <StepLayers step={{ id, order, chrome }} quiet={false} arrives={false} delay={0}>
    <><Step key={id} name={id} /></>
  </StepLayers>
)

beforeEach(() => {
  mounts.length = 0
  jest.useFakeTimers()
})
afterEach(() => jest.useRealTimers())
const hidden = { includeHiddenElements: true }

describe('StepLayers', () => {
  it('keeps the leaving step as a picture, untouched and out of reach, then drops it', async () => {
    const view = await render(flow('a', 0))
    await view.rerender(flow('b', 1))
    expect(mounts).toEqual(['a', 'b'])
    expect(screen.getByText('b 1')).toBeTruthy()
    expect(screen.queryByText('a 0')).toBeNull()
    expect(screen.queryByText('a 0', hidden)).toBeTruthy()
    await act(async () => { jest.advanceTimersByTime(1000) })
    expect(screen.queryByText('a 0', hidden)).toBeNull()
  })

  it('coming back to a step that is still leaving carries on with it', async () => {
    const view = await render(flow('a', 0))
    await view.rerender(flow('b', 1))
    await view.rerender(flow('a', 0))
    expect(mounts).toEqual(['a', 'b'])
    expect(screen.getByText('a 0')).toBeTruthy()
    await act(async () => { jest.advanceTimersByTime(1000) })
    expect(screen.getByText('a 0')).toBeTruthy()
    expect(screen.queryByText('b 1', hidden)).toBeNull()
  })

  it('a step that does work starts again on every visit, even a quick one', async () => {
    const build = () => (
      <StepLayers step={{ id: 'build', order: 1, chrome: false, anew: true }} quiet={false} arrives={false} delay={0}>
        <><Step key="build" name="build" /></>
      </StepLayers>
    )
    const view = await render(flow('a', 0))
    await view.rerender(build())
    await view.rerender(flow('a', 0))
    await view.rerender(build())
    expect(mounts).toEqual(['a', 'build', 'build'])
  })
})
