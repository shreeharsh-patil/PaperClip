export type Result = { name: string; blob: Blob }
const MB = 1024 * 1024
export { MB }
export const PDF_IDS = ['merge-pdf', 'split-pdf', 'rotate-pdf', 'extract-pdf-pages', 'reorder-pdf', 'crop-pdf'] as const
export const IMAGE_IDS = ['resize-image', 'compress-image', 'convert-image', 'crop-image'] as const
export type PdfId = (typeof PDF_IDS)[number]
export type ImageId = (typeof IMAGE_IDS)[number]
export type Format = 'image/png' | 'image/jpeg' | 'image/webp'
export const formatLabel = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP' } as const
const extensions: Record<Format, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const all = (n: number) => Array.from({ length: n }, (_, i) => i)
export function stem(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]/gu, '-').replace(/^[.-]+/, '').slice(0, 70) || 'paperclip'
}

export function pages(input: string, count: number): number[] {
  if (input.length > 2000 || !input.trim()) throw new Error('Enter page numbers or ranges, for example 1-3, 6.')
  const result = new Set<number>()
  for (const part of input.split(',')) {
    const match = /^\s*([1-9]\d*)(?:\s*-\s*([1-9]\d*))?\s*$/.exec(part)
    if (!match) throw new Error('Use comma-separated page numbers and ascending ranges.')
    const start = Number(match[1]), end = Number(match[2] ?? match[1])
    if (start > end || end > count) throw new Error(`Page ranges must be ascending and within 1–${count}.`)
    for (let n = start; n <= end; n++) {
      if (result.has(n - 1)) throw new Error(`Page ${n} is listed more than once.`)
      result.add(n - 1)
    }
  }
  return [...result]
}

export type CropMargins = { top: number; right: number; bottom: number; left: number }

type Box = { x: number; y: number; width: number; height: number }
function croppedPage(media: Box, crop: Box, angle: number, margins: CropMargins, pageNumber: number): Box {
  const x = Math.max(media.x, crop.x), y = Math.max(media.y, crop.y)
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y
  const { top, right, bottom, left } = margins
  const rotation = ((angle % 360) + 360) % 360
  let insets: CropMargins
  switch (rotation) {
    case 0: insets = margins; break
    case 90: insets = { top: right, right: bottom, bottom: left, left: top }; break
    case 180: insets = { top: bottom, right: left, bottom: top, left: right }; break
    case 270: insets = { top: left, right: top, bottom: right, left: bottom }; break
    default: throw new Error(`Page ${pageNumber} has an unsupported rotation.`)
  }
  const result = {
    x: x + insets.left, y: y + insets.bottom,
    width: width - insets.left - insets.right, height: height - insets.bottom - insets.top,
  }
  if (!Object.values(result).every(Number.isFinite) || result.width < 1 || result.height < 1) {
    throw new Error(`Margins leave less than one PDF unit of visible area on page ${pageNumber}. Use smaller margins.`)
  }
  return result
}

export async function runPdf(id: PdfId, files: File[], selection: string, angle: 90 | 180 | 270, margins?: CropMargins): Promise<Result[]> {
  const merge = id === 'merge-pdf'
  if (merge ? files.length < 2 || files.length > 12 : files.length !== 1) {
    throw new Error(merge ? 'Choose 2–12 PDFs.' : 'Choose one PDF.')
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > 75 * MB) throw new Error('PDF inputs must total no more than 75 MiB.')
  const { PDFDocument, degrees } = await import('pdf-lib')
  const load = async (file: File) => {
    try { return await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }) }
    catch { throw new Error(`Could not open ${file.name}. Encrypted and invalid PDFs are not supported.`) }
  }
  const encode = async (doc: Awaited<ReturnType<typeof PDFDocument.create>>, name: string) => ({
    name, blob: new Blob([Uint8Array.from(await doc.save())], { type: 'application/pdf' })
  })
  if (merge) {
    const output = await PDFDocument.create()
    let count = 0
    for (const file of files) {
      const source = await load(file); const size = source.getPageCount(); count += size
      if (count > 300) throw new Error('Combined PDFs may contain up to 300 pages.')
      ;(await output.copyPages(source, all(size))).forEach(page => output.addPage(page))
    }
    if (!count) throw new Error('The inputs have no pages.')
    return [await encode(output, 'paperclip-merged.pdf')]
  }

  const source = await load(files[0]); const count = source.getPageCount(); const prefix = stem(files[0].name)
  if (count < 1 || count > 300) throw new Error('PDF must contain 1–300 pages.')
  const copy = async (indexes: number[], name: string) => {
    const target = await PDFDocument.create()
    ;(await target.copyPages(source, indexes)).forEach(page => target.addPage(page))
    return encode(target, name)
  }
  if (id === 'split-pdf') {
    if (selection.length > 2000) throw new Error('Enter a shorter list of ranges.')
    if (!selection.trim() && count > 25) throw new Error('Enter ranges when splitting a PDF of more than 25 pages.')
    const groups = selection.trim() ? selection.split(';').map(group => pages(group, count)) : all(count).map(i => [i])
    if (groups.length > 25) throw new Error('Split into at most 25 files per run.')
    if (groups.reduce((sum, group) => sum + group.length, 0) > 300) throw new Error('Split outputs may contain up to 300 total pages per run.')
    const results: Result[] = []; let total = 0
    for (const [i, group] of groups.entries()) {
      const result = await copy(group, `${prefix}-part-${i + 1}.pdf`)
      total += result.blob.size
      if (total > 150 * MB) throw new Error('Split results exceed 150 MiB. Select fewer groups per run.')
      results.push(result)
    }
    return results
  }
  if (id === 'crop-pdf') {
    const values = [margins?.top, margins?.right, margins?.bottom, margins?.left]
    if (!margins || !values.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
      throw new Error('Enter a finite, non-negative margin for each edge.')
    }
    if (!values.some(value => value !== 0)) throw new Error('Enter a margin greater than zero for at least one edge.')
    for (const index of selection.trim() ? pages(selection, count) : all(count)) {
      const page = source.getPage(index)
      const box = croppedPage(page.getMediaBox(), page.getCropBox(), page.getRotation().angle, margins, index + 1)
      page.setCropBox(box.x, box.y, box.width, box.height)
    }
    return [await encode(source, `${prefix}-cropped.pdf`)]
  }
  if (id === 'rotate-pdf') {
    for (const i of selection.trim() ? pages(selection, count) : all(count)) {
      const page = source.getPage(i)
      page.setRotation(degrees((page.getRotation().angle + angle) % 360))
    }
    return [await encode(source, `${prefix}-rotated.pdf`)]
  }
  const indexes = pages(selection, count)
  if (id === 'reorder-pdf' && indexes.length !== count) throw new Error(`List all ${count} pages exactly once; use Extract to omit pages.`)
  return [await copy(indexes, `${prefix}-${id === 'reorder-pdf' ? 'reordered' : 'selected-pages'}.pdf`)]
}

export type ImageOptions = { format: Format; quality: number; width?: number; height?: number; x?: number; y?: number }
export function assertImageSize(w: number, h: number) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 8192 || h > 8192 || w * h > 20_000_000) {
    throw new Error('Image dimensions must be at most 8,192 pixels per side and 20 megapixels total.')
  }
}
// Read headers before asking the browser to allocate a decoded bitmap.
export function readImageSize(b: Uint8Array): [number, number] {
  const at = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n))
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length >= 24 && b[0] === 137 && at(1,3) === 'PNG' && at(12,4) === 'IHDR') {
    return [view.getUint32(16), view.getUint32(20)]
  }
  if (b.length >= 30 && at(0,4) === 'RIFF' && at(8,4) === 'WEBP') {
    const c = at(12,4)
    if (c === 'VP8X') return [1 + b[24] + b[25] * 256 + b[26] * 65536, 1 + b[27] + b[28] * 256 + b[29] * 65536]
    if (c === 'VP8L' && b[20] === 0x2f) {
      const fields = view.getUint32(21, true)
      return [1 + (fields & 0x3fff), 1 + ((fields >>> 14) & 0x3fff)]
    }
    if (c === 'VP8 ' && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
    }
  }
  if (b[0] === 255 && b[1] === 216) {
    let i = 2
    while (i + 4 < b.length && b[i] === 255) {
      while (b[i] === 255) i++
      const mark = b[i++]
      if (mark === 0xd9 || mark === 0xda || i + 1 >= b.length) break
      const len = view.getUint16(i)
      if (len < 2 || i + len > b.length) break
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4,0xc8,0xcc].includes(mark) && len >= 7) {
        return [view.getUint16(i + 5), view.getUint16(i + 3)]
      }
      i += len
    }
  }
  throw new Error('Could not read image dimensions. Choose a valid PNG, JPEG or WebP.')
}
export async function getImageFileSize(file: File) {
  if (!file.size || file.size > 25 * MB) throw new Error('Choose one PNG, JPEG or WebP image up to 25 MiB.')
  const dimensions = readImageSize(new Uint8Array(await file.arrayBuffer()))
  assertImageSize(...dimensions)
  return dimensions
}
export async function openImage(file: File) {
  await getImageFileSize(file)
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('The browser could not decode this image.') }
  try { assertImageSize(bitmap.width, bitmap.height); return bitmap } catch (e) { bitmap.close(); throw e }
}
export async function runImage(id: ImageId, file: File, opts: ImageOptions): Promise<Result> {
  const image = await openImage(file)
  const canvas = document.createElement('canvas')
  try {
    const { width: iw, height: ih } = image
    let w = iw, h = ih, sx = 0, sy = 0, sw = iw, sh = ih
    if (id === 'resize-image') {
      if (opts.width == null && opts.height == null) throw new Error('Enter an output width or height.')
      w = opts.width ?? Math.max(1, Math.round(iw * (opts.height ?? ih) / ih))
      h = opts.height ?? Math.max(1, Math.round(ih * w / iw))
    }
    if (id === 'crop-image') {
      sx = opts.x ?? 0; sy = opts.y ?? 0; w = sw = opts.width ?? 0; h = sh = opts.height ?? 0
      if (![sx, sy].every(Number.isInteger) || sx < 0 || sy < 0 || sx + w > iw || sy + h > ih) {
        throw new Error('The crop must stay inside the original image.')
      }
    }
    assertImageSize(w, h); canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas rendering is unavailable.')
    if (opts.format === 'image/jpeg') { ctx.fillStyle = 'white'; ctx.fillRect(0, 0, w, h) }
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, opts.format, opts.quality))
    if (!blob || blob.type !== opts.format) throw new Error('The browser cannot export that image format. Choose PNG or JPEG.')
    return { name: `${stem(file.name)}-${id.replace('-image', '')}.${extensions[opts.format]}`, blob }
  } finally { image.close(); canvas.width = 0; canvas.height = 0 }
}
