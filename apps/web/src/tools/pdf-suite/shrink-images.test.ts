import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { expect, it } from 'vitest'
import { shrinkPdfImages } from './shrink-images'

async function sample(space: string, extra: Record<string, unknown> = {}) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const pixels = Uint8Array.from({ length: 100 * 100 * 3 }, (_, i) => (i * 7919) % 256)
  const ref = doc.context.register(doc.context.stream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, BitsPerComponent: 8, ColorSpace: space, Filter: 'DCTDecode', ...extra } as never))
  page.node.setXObject(PDFName.of('Im0'), ref)
  return doc.save()
}
const encode = async () => ({ bytes: new Uint8Array(500), width: 50, height: 50 })
const image = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().map(([, o]) => o).find(o => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) as PDFRawStream

it('swaps in a smaller photo and updates its size', async () => {
  const result = await shrinkPdfImages(await sample('DeviceRGB'), encode)
  expect(result.changed).toBe(1)
  const swapped = await image(result.bytes)
  expect(swapped.contents.length).toBe(500)
  expect(swapped.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()).toBe(50)
})
it('leaves CMYK and inverted pictures, and results that are not smaller', async () => {
  expect((await shrinkPdfImages(await sample('DeviceCMYK'), encode)).changed).toBe(0)
  expect((await shrinkPdfImages(await sample('DeviceRGB', { Decode: [1, 0, 1, 0, 1, 0] }), encode)).changed).toBe(0)
  expect((await shrinkPdfImages(await sample('DeviceRGB'), async () => ({ bytes: new Uint8Array(40_000), width: 100, height: 100 }))).changed).toBe(0)
})
