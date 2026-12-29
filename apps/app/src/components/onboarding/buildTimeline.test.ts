import { READY_MS } from '../../theme/lyftrMotion'
import { buildTimeline, LANDED_MS, LONG_WAIT_MS } from './buildTimeline'

const at = (elapsed: number, responseAt: number | null, failedAt: number | null = null, reduced = false) => buildTimeline({ elapsed, responseAt, failedAt, reduced })

describe('buildTimeline', () => {
  it('an instant answer still lets the last plates land first', () => {
    expect(at(0, 0)).toEqual({ phase: 'waiting', caption: 'split', errorShown: false, nextAt: LANDED_MS })
    expect(at(LANDED_MS, 0)).toMatchObject({ phase: 'ready', caption: 'ready', nextAt: LANDED_MS + READY_MS })
    expect(at(LANDED_MS + READY_MS, 0)).toMatchObject({ phase: 'done', nextAt: null })
  })

  it('a fast server is through in under two seconds', () => {
    expect(LANDED_MS + READY_MS).toBeLessThan(2000)
  })

  it('waits as long as the server does, and says so once', () => {
    expect(at(LONG_WAIT_MS - 1, null)).toMatchObject({ phase: 'waiting', caption: 'split', nextAt: LONG_WAIT_MS })
    expect(at(60_000, null)).toEqual({ phase: 'waiting', caption: 'match', errorShown: false, nextAt: null })
    expect(at(60_000, 60_000)).toMatchObject({ phase: 'ready', nextAt: 60_000 + READY_MS })
  })

  it('a failure is told once the plates have landed, and never as a plan', () => {
    expect(at(100, null, 50)).toMatchObject({ errorShown: false, nextAt: LANDED_MS })
    expect(at(LANDED_MS, null, 50)).toMatchObject({ phase: 'waiting', errorShown: true, nextAt: null })
    expect(at(5000, null, 5000)).toMatchObject({ errorShown: true })
  })

  it('reduced motion keeps the order and shows the icon long enough to be seen', () => {
    expect(at(LANDED_MS + 500, 0, null, true).phase).toBe('ready')
    expect(at(LANDED_MS + 900, 0, null, true).phase).toBe('done')
  })
})
