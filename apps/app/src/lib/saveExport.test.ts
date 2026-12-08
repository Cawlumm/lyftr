import { saveExport } from './saveExport'

const mockCreate = jest.fn()
const mockWrite = jest.fn()
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache/' },
  File: jest.fn().mockImplementation((dir: string, name: string) => ({
    uri: `${dir}${name}`,
    create: (...a: unknown[]) => mockCreate(...a),
    write: (...a: unknown[]) => mockWrite(...a),
  })),
}))
const mockShare = jest.fn()
const mockAvailable = jest.fn()
jest.mock('expo-sharing', () => ({
  shareAsync: (...a: unknown[]) => mockShare(...a),
  isAvailableAsync: () => mockAvailable(),
}))

afterEach(() => jest.clearAllMocks())

describe('saveExport (native)', () => {
  it('writes the text to a cache file and opens the share sheet on it', async () => {
    mockAvailable.mockResolvedValue(true)
    await saveExport({ text: 'a,b\n', fileName: 'lyftr-export-2026-12-08.csv', mimeType: 'text/csv' }, { dialogTitle: 'Your Lyftr export' })
    expect(mockCreate).toHaveBeenCalledWith({ overwrite: true })
    expect(mockWrite).toHaveBeenCalledWith('a,b\n')
    expect(mockShare).toHaveBeenCalledWith('file:///cache/lyftr-export-2026-12-08.csv', expect.objectContaining({ mimeType: 'text/csv', dialogTitle: 'Your Lyftr export' }))
  })

  it('fails, rather than writing a file nobody can open, where sharing is unavailable', async () => {
    mockAvailable.mockResolvedValue(false)
    await expect(saveExport({ text: '{}', fileName: 'x.json', mimeType: 'application/json' }, { dialogTitle: 't' })).rejects.toThrow()
    expect(mockWrite).not.toHaveBeenCalled()
  })
})
