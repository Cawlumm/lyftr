const mockDownload = jest.fn()
jest.mock('expo-asset', () => ({ Asset: { fromModule: (n: number) => ({ uri: mockUris[n] ?? 'asset_' + n, downloadAsync: () => mockDownload(mockUris[n]) }) } }))
jest.mock('../ui/objects/images', () => ({ OBJECT_IMAGES: { barbell: 1, bench: 2 } }))
jest.mock('./barArt', () => ({ PLATE_FACES: [3, 4] }))

import { isObjectPreloaded, preloadPlates, preloadObjects, resetPreloadArt } from './preloadArt'

const mockUris: Record<number, string | undefined> = { 1: 'http://x/barbell.webp', 2: 'http://x/bench.webp', 3: 'http://x/plate.webp', 4: undefined }
// Native: a picture the dev server serves is downloaded as an asset, which is what gets drawn.
const fetched = mockDownload

beforeEach(() => {
  resetPreloadArt()
  fetched.mockReset().mockResolvedValue(true)
})
afterEach(() => jest.restoreAllMocks())

describe('preloadArt', () => {
  it('fetches each picture once however often it is asked', async () => {
    await Promise.all([preloadObjects(['barbell', 'barbell']), preloadObjects(['barbell', 'bench'])])
    await preloadObjects(['bench'])
    expect(fetched).toHaveBeenCalledTimes(2)
  })

  it('marks an object warm only after its fetch succeeds', async () => {
    let done!: (v: boolean) => void
    fetched.mockReturnValueOnce(new Promise<boolean>((r) => (done = r)))
    const p = preloadObjects(['barbell'])
    expect(isObjectPreloaded('barbell')).toBe(false)
    done(true)
    await p
    expect(isObjectPreloaded('barbell')).toBe(true)
  })

  it('never throws: a failed or rejected fetch resolves and leaves the object cold', async () => {
    fetched.mockRejectedValueOnce(new Error('offline'))
    fetched.mockRejectedValueOnce(new Error('gone'))
    await expect(preloadObjects(['barbell', 'bench'])).resolves.toBeUndefined()
    expect(isObjectPreloaded('barbell')).toBe(false)
    expect(isObjectPreloaded('bench')).toBe(false)
  })

  it('skips bundled (non-http) assets without fetching, and loads every plate', async () => {
    await preloadPlates()
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(fetched).toHaveBeenCalledWith('http://x/plate.webp')
  })
})
