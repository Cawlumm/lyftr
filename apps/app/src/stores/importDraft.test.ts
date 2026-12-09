import { useImportDraft } from './importDraft'
import type { ImportPreview } from '@lyftr/shared'

const preview = { workouts: 1 } as ImportPreview
const file = () => ({ part: {}, name: 'a.csv', size: 1, dispose: jest.fn() })

beforeEach(() => useImportDraft.getState().clear())

describe('importDraft', () => {
  it('clear disposes the file and empties the draft', () => {
    const f = file()
    useImportDraft.getState().set(f, preview)
    expect(useImportDraft.getState().file).toBe(f)
    useImportDraft.getState().clear()
    expect(f.dispose).toHaveBeenCalledTimes(1)
    expect(useImportDraft.getState()).toMatchObject({ file: null, preview: null })
  })

  it('disposes a replaced file but not the same one, and setPreview keeps the file', () => {
    const a = file(); const b = file()
    const s = useImportDraft.getState()
    s.set(a, preview)
    s.set(a, preview)
    expect(a.dispose).not.toHaveBeenCalled()
    s.set(b, preview)
    expect(a.dispose).toHaveBeenCalledTimes(1)
    s.setPreview(b, { workouts: 2 } as ImportPreview)
    expect(useImportDraft.getState().file).toBe(b)
    expect(useImportDraft.getState().preview?.workouts).toBe(2)
    expect(b.dispose).not.toHaveBeenCalled()
  })

  it('setPreview for a file the draft no longer holds is ignored', () => {
    const a = file(); const b = file()
    const s = useImportDraft.getState()
    s.set(a, preview)
    s.set(b, { workouts: 5 } as ImportPreview)
    s.setPreview(a, { workouts: 9 } as ImportPreview)
    expect(useImportDraft.getState().preview?.workouts).toBe(5)
    s.clear()
    s.setPreview(b, { workouts: 9 } as ImportPreview)
    expect(useImportDraft.getState().preview).toBeNull()
  })
})
