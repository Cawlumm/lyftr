import { Text, View } from 'react-native'
import { render, screen } from '@testing-library/react-native'

let mockPath = '/welcome'
jest.mock('expo-router', () => ({ usePathname: () => mockPath }))
let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced }) }))

import { MascotStage, useMascotHome, useMascotStage } from './MascotStage'

// Where he stands, as the elements themselves would answer; the stage is the whole window.
const place = { hero: { x: 0, y: 100, width: 400, height: 400 }, corner: { x: 260, y: 20, width: 100, height: 100 } }
function Screen({ home }: { home: 'hero' | 'corner' }) {
  const from = useMascotStage()?.from() ?? 'nowhere'
  const { ref } = useMascotHome(home)
  ref.current = { getBoundingClientRect: () => place[home] } as never
  return <Text>{`${home} from ${from}`}</Text>
}
const app = (path: string, children: React.ReactNode) => {
  mockPath = path
  return <MascotStage><View>{children}</View></MascotStage>
}

describe('MascotStage', () => {
  it('draws the screen and keeps the travelling picture out of the accessibility tree', async () => {
    await render(app('/welcome', <Screen home="hero" />))
    expect(screen.getByText(/^hero/)).toBeTruthy()
    expect(screen.queryAllByRole('image')).toHaveLength(0)
  })

  it('the first screen opens from nowhere, so its form is simply there', async () => {
    await render(app('/login', <Screen home="corner" />))
    expect(screen.getByText('corner from nowhere')).toBeTruthy()
  })

  it('a screen drawn without the stage still shows him', async () => {
    await render(<Screen home="corner" />)
    expect(screen.getByText(/^corner/)).toBeTruthy()
  })

  it.each([false, true])('survives going back and forth faster than he walks (reduced motion %s)', async (reduced) => {
    mockReduced = reduced
    const hero = <Screen key="hero" home="hero" />
    const view = await render(app('/welcome', hero))
    for (const path of ['/register', '/welcome', '/login', '/register', '/welcome']) {
      await view.rerender(app(path, path === '/welcome' ? hero : [hero, <Screen key={path} home="corner" />]))
    }
    expect(screen.getByText(/^hero/)).toBeTruthy()
  })
})
