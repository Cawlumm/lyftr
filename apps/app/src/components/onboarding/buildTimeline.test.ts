import { buildTimeline, beatStarts, ERROR_MAX_WAIT_MS } from './buildTimeline'
import { FINISH_BEAT_MS } from './barMotion'

const at = (elapsed: number, responseAt: number | null, failedAt: number | null = null, reduced = false) =>
  buildTimeline({ elapsed, responseAt, failedAt, reduced })

describe('buildTimeline, full motion', () => {
  it('starts on the bare bar with the split caption', () => {
    const s = at(0, null)
    expect(s.beat).toBe(0)
    expect(s.caption).toEqual({ kind: 'split', factIndex: null })
    expect(s.done).toBe(false)
    expect(s.nextAt).toBe(420)
  })

  it('puts the large plates on by time while the request is out, with stage words', () => {
    expect(at(430, null).beat).toBe(1)
    expect(at(430, null).caption.kind).toBe('match')
    expect(at(850, null).beat).toBe(2)
    expect(at(850, null).caption.kind).toBe('match')
  })

  it('holds on the large plates for a slow server and never moves by time alone', () => {
    for (const elapsed of [1300, 5000, 60000]) {
      const s = at(elapsed, null)
      expect(s.beat).toBe(2)
      expect(s.done).toBe(false)
      expect(s.nextAt).toBeNull()
    }
  })

  it('carries on from the answer: a late answer starts the small plates then, with plan facts', () => {
    expect(at(4999, null).beat).toBe(2)
    const s = at(5000, 5000)
    expect(s.beat).toBe(3)
    expect(s.caption).toEqual({ kind: 'fact', factIndex: 0 })
    expect(at(5000 + 360, 5000).beat).toBe(4)
    expect(at(5000 + 360, 5000).caption).toEqual({ kind: 'fact', factIndex: 1 })
    expect(at(5000 + 720, 5000).beat).toBe(5)
    expect(at(5000 + 720 + 350, 5000).beat).toBe(6)
    expect(at(5000 + 720 + 350, 5000).caption.kind).toBe('ready')
    const end = 5000 + 360 + 360 + 350 + FINISH_BEAT_MS
    expect(at(end - 1, 5000).done).toBe(false)
    expect(at(end, 5000).done).toBe(true)
  })

  it('an answer that is already in turns every remaining plate beat into a fact', () => {
    const facts = [430, 850, 1300, 1700].map((e) => at(e, 10).caption)
    expect(facts).toEqual([
      { kind: 'fact', factIndex: 0 },
      { kind: 'fact', factIndex: 1 },
      { kind: 'fact', factIndex: 2 },
      { kind: 'fact', factIndex: 3 },
    ])
  })

  it('an answer in mid-way keeps the stage words of the beats already begun, then counts facts from the first', () => {
    expect(at(430, 900).caption.kind).toBe('match')
    expect(at(850, 900).caption.kind).toBe('match')
    expect(at(1300, 900).caption).toEqual({ kind: 'fact', factIndex: 0 })
    expect(at(1700, 900).caption).toEqual({ kind: 'fact', factIndex: 1 })
  })

  it('keeps the last plate caption through the hold, then says ready on the lift', () => {
    expect(at(2000, 10).beat).toBe(5)
    expect(at(2000, 10).caption).toEqual({ kind: 'fact', factIndex: 3 })
    expect(at(2400, 10).caption.kind).toBe('ready')
  })

  it('an instant answer takes 3.6 s from the pictures being ready: 2.33 s of plates, then the three hops', () => {
    expect(beatStarts(-20, false)[6]).toBe(2330)
    const end = beatStarts(-20, false)[6] + FINISH_BEAT_MS
    expect(end).toBe(3600)
    expect(at(end - 1, -20).done).toBe(false)
    expect(at(end, -20).done).toBe(true)
  })

  it('names the next boundary so the scheduler sleeps exactly that long', () => {
    expect(at(0, 10).nextAt).toBe(420)
    expect(at(430, 10).nextAt).toBe(840)
    expect(at(2400, 10).nextAt).toBe(3600)
    expect(at(3600, 10).nextAt).toBeNull()
  })
})

describe('buildTimeline, failure', () => {
  it('shows the error after the beat it landed in', () => {
    const s = at(750, null, 700)
    expect(s.errorAt).toBe(840)
    expect(s.errorShown).toBe(false)
    expect(at(840, null, 700).errorShown).toBe(true)
  })

  it('never makes the error wait longer than 320 ms', () => {
    expect(at(0, null, 10).errorAt).toBe(10 + ERROR_MAX_WAIT_MS)
    expect(at(0, null, 10).errorAt).toBeLessThanOrEqual(10 + ERROR_MAX_WAIT_MS)
  })

  it('shows it at once when the failure lands on a beat that is only holding', () => {
    expect(at(3000, null, 3000).errorShown).toBe(true)
  })

  it('freezes the bar on the beat it had, with plates kept and no done', () => {
    const s = at(9000, null, 500)
    expect(s.errorShown).toBe(true)
    expect(s.errorAt).toBe(820)
    expect(s.beat).toBe(1)
    expect(s.done).toBe(false)
    expect(s.nextAt).toBeNull()
  })

  it('a failure before the pictures are ready counts from the first beat', () => {
    expect(at(0, null, -400).errorAt).toBe(ERROR_MAX_WAIT_MS)
  })
})

describe('buildTimeline, reduced motion', () => {
  it('advances on a steady 450 ms cadence and ends in about 2.4 s', () => {
    expect([0, 300, 750, 1200, 1650].map((e) => at(e, -1, null, true).beat)).toEqual([0, 1, 2, 3, 4])
    expect(at(2100, -1, null, true).beat).toBe(6)
    expect(at(2399, -1, null, true).done).toBe(false)
    expect(at(2400, -1, null, true).done).toBe(true)
  })

  it('has no hold beat', () => {
    expect(beatStarts(-1, true)[5]).toBe(beatStarts(-1, true)[6])
  })

  it('still waits for the answer before the small plates', () => {
    expect(at(10000, null, null, true).beat).toBe(2)
  })
})
