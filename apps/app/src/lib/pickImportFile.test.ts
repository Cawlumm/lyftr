import { Platform } from 'react-native'
import { pickImportFile } from './pickImportFile'
import { pickImportFile as pickWeb } from './pickImportFile.web'  // eslint-disable-line import/no-duplicates
import { apiErrorMessage } from '@lyftr/shared'

const mockGet = jest.fn()
jest.mock('./documentModules', () => ({ loadDocumentPicker: async () => ({ getDocumentAsync: (...a: unknown[]) => mockGet(...a) }) }))
const mockDelete = jest.fn()
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({ uri, delete: () => mockDelete(uri) })),
}))

afterEach(() => { jest.clearAllMocks(); Platform.OS = 'ios' })

describe('pickImportFile (native)', () => {
  it('returns the part, null on cancel, dispose deletes the cache copy', async () => {
    mockGet.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/h.csv', name: 'h.csv', size: 1200 }] })
    const file = await pickImportFile()
    expect(mockGet).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: true, multiple: false })
    expect(file).toMatchObject({ part: { uri: 'file:///cache/h.csv', name: 'h.csv', type: 'text/csv' }, name: 'h.csv', size: 1200 })
    expect(mockDelete).not.toHaveBeenCalled()
    file!.dispose()
    expect(mockDelete).toHaveBeenCalledWith('file:///cache/h.csv')

    mockGet.mockResolvedValueOnce({ canceled: true, assets: null })
    expect(await pickImportFile()).toBeNull()
  })

  it('on Android reads the file in place: no cache copy is asked for, so none is left to delete', async () => {
    Platform.OS = 'android'
    const uri = 'content://com.android.providers.downloads.documents/document/42'
    mockGet.mockResolvedValueOnce({ canceled: false, assets: [{ uri, name: 'h.csv', size: 1200 }] })
    const file = await pickImportFile()
    expect(mockGet).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: false, multiple: false })
    expect(file!.part).toMatchObject({ uri })
    file!.dispose()
    expect(mockDelete).not.toHaveBeenCalled()

    mockGet.mockResolvedValueOnce({ canceled: false, assets: [{ uri, name: 'big.csv', size: 21 * 1024 * 1024 }] })
    await expect(pickImportFile()).rejects.toBeDefined()
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it('swallows a failed delete', async () => {
    mockGet.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///c.csv', name: 'c.csv' }] })
    const file = await pickImportFile()
    expect(file!.size).toBeNull()
    mockDelete.mockImplementationOnce(() => { throw new Error('gone') })
    expect(() => file!.dispose()).not.toThrow()
  })

  it('refuses a file over 20 MB without uploading, in the server\'s words, and deletes the copy', async () => {
    mockGet.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///big.csv', name: 'big.csv', size: 21 * 1024 * 1024 }] })
    const err = await pickImportFile().catch((e) => e)
    expect(err.response.data.code).toBe('IMPORT_FILE_TOO_LARGE')
    expect(apiErrorMessage(err, 'fallback')).not.toBe('fallback')
    expect(mockDelete).toHaveBeenCalledWith('file:///big.csv')
  })
})

describe('pickImportFile (web)', () => {
  type Listener = () => void
  let input: any
  const winListeners: Record<string, Listener> = {}
  beforeEach(() => {
    jest.useRealTimers()
    const listeners: Record<string, Listener> = {}
    input = {
      style: {}, files: null as unknown, click: jest.fn(), remove: jest.fn(),
      addEventListener: (n: string, fn: Listener) => { listeners[n] = fn },
      fire: (n: string) => listeners[n](),
    }
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { addEventListener: (n: string, fn: Listener) => { winListeners[n] = fn }, removeEventListener: (n: string) => { delete winListeners[n] } },
    })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: () => input, body: { appendChild: jest.fn() } },
    })
  })

  it('returns the File and null on cancel', async () => {
    const p = pickWeb()
    expect(input.type).toBe('file')
    expect(input.accept).toBe('.csv,text/csv')
    expect(input.click).toHaveBeenCalled()
    const f = { name: 'h.csv', size: 10 }
    input.files = [f]
    input.fire('change')
    const file = await p
    expect(file).toMatchObject({ part: f, name: 'h.csv', size: 10 })
    expect(() => file!.dispose()).not.toThrow()
    expect(input.remove).toHaveBeenCalled()

    const q = pickWeb()
    input.fire('cancel')
    expect(await q).toBeNull()
  })

  it('settles null when the window regains focus with no change, for browsers without a cancel event', async () => {
    jest.useFakeTimers()
    const p = pickWeb()
    winListeners.focus()
    jest.advanceTimersByTime(1000)
    expect(await p).toBeNull()
    expect(input.remove).toHaveBeenCalled()
    expect(winListeners.focus).toBeUndefined()
    jest.useRealTimers()
  })

  it('a change arriving after focus still wins over the grace timer', async () => {
    jest.useFakeTimers()
    const p = pickWeb()
    winListeners.focus()
    jest.advanceTimersByTime(300)
    input.files = [{ name: 'h.csv', size: 10 }]
    input.fire('change')
    jest.advanceTimersByTime(2000)
    expect(await p).toMatchObject({ name: 'h.csv' })
    jest.useRealTimers()
  })

  it('refuses a file over 20 MB', async () => {
    const p = pickWeb()
    input.files = [{ name: 'big.csv', size: 25 * 1024 * 1024 }]
    input.fire('change')
    await expect(p).rejects.toMatchObject({ response: { data: { code: 'IMPORT_FILE_TOO_LARGE' } } })
  })
})
