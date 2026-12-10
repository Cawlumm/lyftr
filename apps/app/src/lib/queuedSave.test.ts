import { runQueuedSave, SAVE_WAIT_MS, type SaveOutbox } from './queuedSave'

// A fake outbox. `attempt` is the lever: resolve it, reject it, or leave it hanging, which is
// gym wifi that accepts the connection and never answers.
const make = (attempt: () => Promise<any>, enqueue: () => Promise<void> = async () => {}) => {
  const outbox: SaveOutbox<{ client_id: string }, any> = {
    enqueue: jest.fn(enqueue),
    attempt: jest.fn(attempt),
    remove: jest.fn(async () => {}),
  }
  return outbox
}
const entry = { client_id: 'cid-1' }

beforeEach(() => { jest.useFakeTimers() })
afterEach(() => { jest.useRealTimers() })

describe('runQueuedSave', () => {
  it('answered in time is saved', async () => {
    const outbox = make(async () => ({ outcome: 'sent', result: { id: 5 } }))
    const saved = await runQueuedSave(outbox, entry)
    expect(saved).toEqual({ status: 'saved', sent: { outcome: 'sent', result: { id: 5 } } })
    expect(outbox.enqueue).toHaveBeenCalledWith(entry)
    expect(outbox.remove).not.toHaveBeenCalled()
  })

  it('a refusal removes the entry and throws', async () => {
    const refusal = { response: { status: 422, data: { error: 'bad', code: 'X' } } }
    const outbox = make(async () => ({ outcome: 'rejected', error: refusal }))
    await expect(runQueuedSave(outbox, entry)).rejects.toBe(refusal)
    expect(outbox.remove).toHaveBeenCalledWith('cid-1')
  })

  it('a log deleted since its first save throws as a refusal does', async () => {
    const gone = { response: { status: 410, data: { error: 'deleted', code: 'ENTRY_DELETED' } } }
    const outbox = make(async () => ({ outcome: 'gone', error: gone }))
    await expect(runQueuedSave(outbox, entry)).rejects.toBe(gone)
    expect(outbox.remove).toHaveBeenCalledWith('cid-1')
  })

  it('silence queues and returns', async () => {
    const outbox = make(() => new Promise(() => {}))
    const done = runQueuedSave(outbox, entry)
    await jest.advanceTimersByTimeAsync(SAVE_WAIT_MS - 1)
    let settled = false
    void done.then(() => { settled = true })
    await jest.advanceTimersByTimeAsync(0)
    expect(settled).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toEqual({ status: 'queued', clientId: 'cid-1' })
    expect(outbox.remove).not.toHaveBeenCalled()
  })

  it('a retry or auth answer keeps the entry and returns queued', async () => {
    for (const outcome of ['retry', 'auth']) {
      const outbox = make(async () => ({ outcome, error: new Error('no answer') }))
      await expect(runQueuedSave(outbox, entry)).resolves.toEqual({ status: 'queued', clientId: 'cid-1' })
      expect(outbox.remove).not.toHaveBeenCalled()
    }
  })

  it('a failed enqueue changes nothing', async () => {
    const outbox = make(async () => ({ outcome: 'sent' }), async () => { throw new Error('disk full') })
    await expect(runQueuedSave(outbox, entry)).rejects.toThrow('disk full')
    expect(outbox.attempt).not.toHaveBeenCalled()
    expect(outbox.remove).not.toHaveBeenCalled()
  })
})
