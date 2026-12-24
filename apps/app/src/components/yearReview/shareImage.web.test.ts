import {
  canShareImageFiles, prepareCardImage, saveCardImage, shareCardImage, SHARE_HEIGHT, SHARE_WIDTH,
} from './shareImage.web'

jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ uri: 'font.ttf' }) } }))

// The native jest preset has no DOM (jsdom cannot load under it), so the few browser globals the
// module touches are small fakes: enough to check what is drawn, named, revoked and handed over.
let urls: string[]
let revoked: string[]
let drawn: [number, number][]
let markup: string[]
let anchors: { download: string; href: string; click: jest.Mock; remove: jest.Mock }[]

class FakeEl {
  attrs: Record<string, string> = {}
  constructor(public tagName: string, private inner: FakeEl | null = null) {}
  cloneNode() { const c = new FakeEl(this.tagName); c.attrs = { ...this.attrs }; return c }
  setAttribute(k: string, v: string) { this.attrs[k] = v }
  removeAttribute(k: string) { delete this.attrs[k] }
  querySelector() { return this.inner }
}

const svg = () => { const el = new FakeEl('svg'); el.attrs = { viewBox: '0 0 1080 1920', width: '100%', style: 'x' }; return el }
const host = () => new FakeEl('div', svg())

beforeEach(() => {
  urls = []
  revoked = []
  drawn = []
  markup = []
  anchors = []
  jest.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    void (b as Blob).text().then((t) => markup.push(t))
    urls.push(`blob:mock/${urls.length}`)
    return urls[urls.length - 1]
  })
  jest.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => { revoked.push(u) })
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_v: string) { queueMicrotask(() => this.onload?.()) }
  }
  const g = globalThis as Record<string, unknown>
  g.Image = FakeImage
  g.XMLSerializer = class { serializeToString(el: FakeEl) { return JSON.stringify(el.attrs) } }
  g.document = {
    body: { appendChild: jest.fn() },
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0, height: 0,
          getContext: () => ({ drawImage: (_i: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]) }),
          toBlob: (cb: (b: Blob) => void) => cb(new Blob(['png'], { type: 'image/png' })),
        }
      }
      const a = { download: '', href: '', click: jest.fn(), remove: jest.fn() }
      anchors.push(a)
      return a
    },
  }
  g.navigator = {}
})

afterEach(() => {
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe('prepareCardImage', () => {
  it('draws the rendered svg at 1080x1920, names the file and revokes its object URL', async () => {
    const img = await prepareCardImage(host(), { year: 2026, kind: 'total' })
    expect(img.fileName).toBe('lyftr-2026-total.png')
    expect(img.blob.type).toBe('image/png')
    expect(drawn).toEqual([[SHARE_WIDTH, SHARE_HEIGHT]])
    expect(revoked).toEqual(urls)
    await new Promise((r) => setTimeout(r, 0))
    const attrs = JSON.parse(markup[0])
    expect(attrs).toMatchObject({ xmlns: 'http://www.w3.org/2000/svg', width: '1080', height: '1920' })
    expect(attrs.style).toBeUndefined()
  })

  it('carries the fonts its text names inside the picture, and no others', async () => {
    const g = globalThis as Record<string, unknown>
    g.XMLSerializer = class { serializeToString() { return '<svg a="1"><text font-family="Outfit_700Bold">x</text></svg>' } }
    g.FileReader = class { result = 'data:font/ttf;base64,AA'; onload?: () => void; readAsDataURL() { queueMicrotask(() => this.onload?.()) } }
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => new Blob(['f']) } as unknown as Response)
    await prepareCardImage(host(), { kind: 'bars' })
    await new Promise((r) => setTimeout(r, 0))
    expect(markup[0]).toContain("@font-face{font-family:'Outfit_700Bold';src:url(data:font/ttf;base64,AA)}")
    expect(markup[0]).not.toContain('PlusJakartaSans')
  })

  it('fails when there is no svg to draw', async () => {
    await expect(prepareCardImage(new FakeEl('div'), { year: 2026, kind: 'total' })).rejects.toThrow()
    await expect(prepareCardImage(null, { year: 2026, kind: 'total' })).rejects.toThrow()
  })
})

describe('saveCardImage', () => {
  it('downloads through a temporary link and revokes the URL afterwards', async () => {
    jest.useFakeTimers()
    await saveCardImage({ blob: new Blob(['x']), fileName: 'lyftr-2026-total.png' })
    expect(anchors).toHaveLength(1)
    expect(anchors[0].download).toBe('lyftr-2026-total.png')
    expect(anchors[0].href).toBe(urls[0])
    expect(anchors[0].click).toHaveBeenCalledTimes(1)
    expect(anchors[0].remove).toHaveBeenCalled()
    expect(revoked).toEqual([])
    jest.runAllTimers()
    expect(revoked).toEqual(urls)
  })
})

describe('sharing files', () => {
  const image = { blob: new Blob(['x']), fileName: 'lyftr-2026-total.png' }

  it('is unavailable without navigator.canShare, or when it refuses files', () => {
    expect(canShareImageFiles()).toBe(false)
    Object.assign(globalThis.navigator, { share: jest.fn(), canShare: jest.fn(() => false) })
    expect(canShareImageFiles()).toBe(false)
    Object.assign(globalThis.navigator, { canShare: jest.fn(() => true) })
    expect(canShareImageFiles()).toBe(true)
  })

  it('shares the PNG as a file', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    Object.assign(globalThis.navigator, { share })
    await shareCardImage(image, { dialogTitle: 'Share this card' })
    const arg = share.mock.calls[0][0] as { files: File[] }
    expect(arg.files[0].name).toBe('lyftr-2026-total.png')
    expect(arg.files[0].type).toBe('image/png')
  })

  it('treats dismissing the share sheet as success, and reports real failures', async () => {
    Object.assign(globalThis.navigator, { share: jest.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })) })
    await expect(shareCardImage(image, { dialogTitle: 't' })).resolves.toBeUndefined()
    Object.assign(globalThis.navigator, { share: jest.fn().mockRejectedValue(new Error('denied')) })
    await expect(shareCardImage(image, { dialogTitle: 't' })).rejects.toThrow('denied')
  })
})
