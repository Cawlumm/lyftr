import { Image } from 'react-native'

jest.mock('expo-asset', () => ({ Asset: { fromModule: (n: number) => ({ uri: mockUris[n] ?? 'asset_' + n }) } }))
jest.mock('../ui/objects/images', () => ({ OBJECT_IMAGES: { barbell: 1, bench: 2 } }))
jest.mock('./buildingImages', () => ({ BUILDING_IMAGES: { bar: 3, largeLeft: 4 } }))

import { isObjectPreloaded, preloadBuildingLayers, preloadObjects, resetPreloadArt } from './preloadArt'

const mockUris: Record<number, string | undefined> = { 1: 'http://x/barbell.webp', 2: 'http://x/bench.webp', 3: 'http://x/bar.webp', 4: undefined }
let prefetch: jest.SpyInstance

beforeEach(() => {
  resetPreloadArt()
  prefetch = jest.spyOn(Image, 'prefetch').mockResolvedValue(true)
})
afterEach(() => jest.restoreAllMocks())

describe('preloadArt', () => {
  it('fetches each picture once however often it is asked', async () => {
    await Promise.all([preloadObjects(['barbell', 'barbell']), preloadObjects(['barbell', 'bench'])])
    await preloadObjects(['bench'])
    expect(prefetch).toHaveBeenCalledTimes(2)
  })

  it('marks an object warm only after its fetch succeeds', async () => {
    let done!: (v: boolean) => void
    prefetch.mockReturnValueOnce(new Promise<boolean>((r) => (done = r)))
    const p = preloadObjects(['barbell'])
    expect(isObjectPreloaded('barbell')).toBe(false)
    done(true)
    await p
    expect(isObjectPreloaded('barbell')).toBe(true)
  })

  it('never throws: a failed or rejected fetch resolves and leaves the object cold', async () => {
    prefetch.mockRejectedValueOnce(new Error('offline'))
    prefetch.mockResolvedValueOnce(false)
    await expect(preloadObjects(['barbell', 'bench'])).resolves.toBeUndefined()
    expect(isObjectPreloaded('barbell')).toBe(false)
    expect(isObjectPreloaded('bench')).toBe(false)
  })

  it('skips bundled (non-http) assets without fetching, and loads every building layer', async () => {
    await preloadBuildingLayers()
    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch).toHaveBeenCalledWith('http://x/bar.webp')
  })
})
