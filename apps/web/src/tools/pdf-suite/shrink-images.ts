import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, type PDFObject } from 'pdf-lib'

const name = (key: string) => PDFName.of(key)

/** 1 for grey, 3 for RGB, otherwise undefined: CMYK, palettes and spot colours are left alone. */
function components(doc: PDFDocument, value: PDFObject | undefined): 1 | 3 | undefined {
  const space = doc.context.lookup(value)
  if (space === name('DeviceRGB')) return 3
  if (space === name('DeviceGray')) return 1
  if (!(space instanceof PDFArray)) return
  const kind = doc.context.lookup(space.get(0))
  if (kind === name('CalRGB')) return 3
  if (kind === name('CalGray')) return 1
  if (kind !== name('ICCBased')) return
  const profile = doc.context.lookup(space.get(1))
  const count = profile instanceof PDFStream ? doc.context.lookup(profile.dict.get(name('N'))) : undefined
  return count instanceof PDFNumber && (count.asNumber() === 3 || count.asNumber() === 1) ? count.asNumber() as 1 | 3 : undefined
}

export type Encode = (image: { jpeg: Uint8Array } | { pixels: Uint8Array; channels: 1 | 3 }, width: number, height: number) => Promise<{ bytes: Uint8Array; width: number; height: number } | undefined>

/** Re-encodes photos in a PDF with `encode`, keeping each result only when it is smaller. Text and drawings are untouched. */
export async function shrinkPdfImages(bytes: Uint8Array, encode: Encode): Promise<{ bytes: Uint8Array; changed: number }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const masks = new Set<PDFObject>()
  const images: [Parameters<typeof doc.context.assign>[0], PDFRawStream][] = []
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.get(name('Subtype')) !== name('Image')) continue
    images.push([ref, object])
    for (const key of ['SMask', 'Mask']) { const mask = object.dict.get(name(key)); if (mask) masks.add(mask) }
  }
  let changed = 0
  for (const [ref, image] of images) {
    const { dict } = image
    const number = (key: string) => { const value = doc.context.lookup(dict.get(name(key))); return value instanceof PDFNumber ? value.asNumber() : 0 }
    const width = number('Width'), height = number('Height'), channels = components(doc, dict.get(name('ColorSpace')))
    // Colour-key masks and decode arrays depend on exact pixel values, which JPEG does not keep.
    if (masks.has(ref) || !channels || number('BitsPerComponent') !== 8 || dict.has(name('Decode')) || doc.context.lookup(dict.get(name('Mask'))) instanceof PDFArray) continue
    if (image.contents.length < 20_000 || width < 1 || height < 1 || width * height > 50_000_000) continue
    let filter = doc.context.lookup(dict.get(name('Filter')))
    if (filter instanceof PDFArray && filter.size() === 1) filter = doc.context.lookup(filter.get(0))
    let source: Parameters<Encode>[0]
    if (filter === name('DCTDecode')) source = { jpeg: image.contents }
    else if (filter === name('FlateDecode') && !dict.has(name('DecodeParms'))) {
      const pixels = decodePDFRawStream(image).decode()
      if (pixels.length < width * height * channels) continue
      source = { pixels, channels }
    } else continue
    const result = await encode(source, width, height)
    if (!result || result.bytes.length >= image.contents.length * .95) continue
    const next = dict.clone(doc.context) as PDFDict
    next.set(name('Filter'), name('DCTDecode'))
    next.delete(name('DecodeParms'))
    next.set(name('ColorSpace'), name('DeviceRGB'))
    next.set(name('Width'), PDFNumber.of(result.width))
    next.set(name('Height'), PDFNumber.of(result.height))
    next.set(name('Length'), PDFNumber.of(result.bytes.length))
    doc.context.assign(ref, PDFRawStream.of(next, result.bytes))
    changed++
  }
  return changed ? { bytes: await doc.save({ updateFieldAppearances: false }), changed } : { bytes, changed }
}

/** Worker-side encoder: fits the longest side to `maxSide` and saves as JPEG. */
export const canvasEncoder = (maxSide: number, quality: number): Encode => async (image, width, height) => {
  let bitmap: ImageBitmap
  if ('jpeg' in image) {
    // PDF readers ignore a photo's rotation tag, so it must be ignored here too.
    try { bitmap = await createImageBitmap(new Blob([new Uint8Array(image.jpeg)], { type: 'image/jpeg' }), { imageOrientation: 'none' }) } catch { return }
  } else {
    const data = new ImageData(width, height)
    for (let i = 0, from = 0; i < data.data.length; i += 4, from += image.channels) {
      for (let c = 0; c < 3; c++) data.data[i + c] = image.pixels[from + (image.channels === 3 ? c : 0)]
      data.data[i + 3] = 255
    }
    bitmap = await createImageBitmap(data)
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
  } finally { bitmap.close() }
}
