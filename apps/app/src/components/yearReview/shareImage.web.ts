export const SHARE_WIDTH = 1080
export const SHARE_HEIGHT = 1920

export interface PreparedImage {
  blob: Blob
  fileName: string
}

export interface ShareImageInfo {
  year: number
  kind: string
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

// The card is pure SVG with no external images, so the serialized markup draws to a canvas without
// tainting it. Size and namespace are set on a clone: a standalone SVG document has neither.
const serialize = (svg: SVGSVGElement): string => {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', SVG_NS)
  clone.setAttribute('width', String(SHARE_WIDTH))
  clone.setAttribute('height', String(SHARE_HEIGHT))
  clone.removeAttribute('style')
  return new XMLSerializer().serializeToString(clone)
}

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('share card could not be drawn'))
    img.src = url
  })

export async function prepareCardImage(target: unknown, info: ShareImageInfo): Promise<PreparedImage> {
  const markup = serialize(findSvg(target))
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = SHARE_WIDTH
    canvas.height = SHARE_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas unavailable')
    ctx.drawImage(img, 0, 0, SHARE_WIDTH, SHARE_HEIGHT)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('png encoding failed')
    return { blob, fileName: `lyftr-${info.year}-${info.kind}.png` }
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
