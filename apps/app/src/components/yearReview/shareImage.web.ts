import { Asset } from 'expo-asset'
import { SHARE_FONT_FILES } from '../share/fonts'
export const SHARE_WIDTH = 1080
export const SHARE_HEIGHT = 1920

export interface PreparedImage {
  blob: Blob
  fileName: string
}

export interface ShareImageInfo {
  /** The file is `lyftr-<year>-<kind>.png`; a card of no year leaves it out. */
  year?: number
  kind: string
  /** The PNG's size, 1080x1920 when not said. */
  width?: number
  height?: number
}

const SVG_NS = 'http://www.w3.org/2000/svg'

const findSvg = (target: unknown): SVGSVGElement => {
  const el = target as Element | null
  if (el && typeof el.querySelector === 'function') {
    if (el.tagName?.toLowerCase() === 'svg') return el as SVGSVGElement
    const svg = el.querySelector('svg')
    if (svg) return svg as SVGSVGElement
  }
  throw new Error('share card not rendered')
}

const dataUrl = async (url: string): Promise<string> => {
  const res = await fetch(url)
  if (!res.ok) throw new Error('share card picture did not load')
  const blob = await res.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('share card picture unreadable'))
    reader.readAsDataURL(blob)
  })
}

// An SVG drawn as an image loads nothing from outside itself, so each picture goes in as data.
const inlinePictures = async (svg: SVGSVGElement): Promise<void> => {
  const pictures = Array.from(svg.querySelectorAll?.('image') ?? [])
  const read = new Map<string, Promise<string>>()
  await Promise.all(pictures.map(async (p) => {
    const href = p.getAttribute('href') ?? p.getAttribute('xlink:href')
    if (!href || href.startsWith('data:')) return
    if (!read.has(href)) read.set(href, dataUrl(href))
    p.removeAttribute('xlink:href')
    p.setAttribute('href', await read.get(href)!)
  }))
}

// Nor fonts: the page's are not its own, so the ones it uses go in as data too.
const fontFaces = async (markup: string): Promise<string> => {
  const used = Object.keys(SHARE_FONT_FILES).filter((name) => markup.includes(name))
  const faces = await Promise.all(used.map(async (name) =>
    `@font-face{font-family:'${name}';src:url(${await dataUrl(Asset.fromModule(SHARE_FONT_FILES[name]).uri)})}`))
  return faces.join('')
}

// Every picture is inside the markup, so it draws to a canvas without tainting it. Size and
// namespace are set on a clone: a standalone SVG document has neither.
const serialize = async (svg: SVGSVGElement, width: number, height: number): Promise<string> => {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', SVG_NS)
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.removeAttribute('style')
  await inlinePictures(clone)
  const markup = new XMLSerializer().serializeToString(clone)
  const faces = await fontFaces(markup)
  // Right after the opening tag.
  return faces ? markup.replace(/^(<svg[^>]*>)/, `$1<style>${faces}</style>`) : markup
}

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('share card could not be drawn'))
    img.src = url
  })

export async function prepareCardImage(target: unknown, info: ShareImageInfo): Promise<PreparedImage> {
  const { width = SHARE_WIDTH, height = SHARE_HEIGHT } = info
  const markup = await serialize(findSvg(target), width, height)
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas unavailable')
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('png encoding failed')
    return { blob, fileName: `${['lyftr', info.year, info.kind].filter(Boolean).join('-')}.png` }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const asFile = (image: PreparedImage) => new File([image.blob], image.fileName, { type: 'image/png' })

export const canShareImageFiles = (): boolean => {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') {
    return false
  }
  try {
    return navigator.canShare({ files: [new File([], 'lyftr.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}

export async function shareCardImage(image: PreparedImage, opts: { dialogTitle: string }): Promise<void> {
  try {
    await navigator.share({ files: [asFile(image)], title: opts.dialogTitle })
  } catch (err) {
    // Closing the share sheet is an answer, not a failure.
    if ((err as { name?: string })?.name === 'AbortError') return
    throw err
  }
}

export async function saveCardImage(image: PreparedImage): Promise<void> {
  const url = URL.createObjectURL(image.blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = image.fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    // The download has started by the time click() returns; revoking later keeps Safari happy.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
