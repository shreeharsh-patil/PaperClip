import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import { assertImageSize, pages, readImageSize, runPdf, stem } from './engine'

async function fixture(name: string, sizes: number[]) {
  const doc = await PDFDocument.create()
  for (const width of sizes) doc.addPage([width, 400])
  return new File([Uint8Array.from(await doc.save())], name, { type: 'application/pdf' })
}
async function load(blob: Blob) { return PDFDocument.load(await blob.arrayBuffer()) }
async function widths(blob: Blob) { return (await load(blob)).getPages().map(page => page.getWidth()) }

describe('PDF operations', () => {
  it('validates one-based ranges and preserves selection order', () => {
    expect(pages('5, 1 - 3', 5)).toEqual([4, 0, 1, 2])
    for (const sample of ['', '0', '3-2', '6', '1,1-3', '1,', '1-9007199254740992']) expect(() => pages(sample, 5)).toThrow()
  })
  it('merges in file order', async () => {
    const out = await runPdf('merge-pdf', [await fixture('b.pdf', [300]), await fixture('a.pdf', [100, 200])], '', 90)
    expect(await widths(out[0].blob)).toEqual([300, 100, 200])
  })
  it('splits explicit groups or one page per file', async () => {
    const file = await fixture('input.pdf', [100, 200, 300])
    const explicit = await runPdf('split-pdf', [file], '1-2;3', 90)
    expect(await Promise.all(explicit.map(x => widths(x.blob)))).toEqual([[100, 200], [300]])
    const single = await runPdf('split-pdf', [file], '', 90)
    expect(await Promise.all(single.map(x => widths(x.blob)))).toEqual([[100], [200], [300]])
  })
  it('extracts a subset and reorders a complete selection', async () => {
    const file = await fixture('input.pdf', [100, 200, 300])
    const extract = await runPdf('extract-pdf-pages', [file], '3,1', 90)
    expect(await widths(extract[0].blob)).toEqual([300, 100])
    const ordered = await runPdf('reorder-pdf', [file], '3,1,2', 90)
    expect(await widths(ordered[0].blob)).toEqual([300, 100, 200])
    await expect(runPdf('reorder-pdf', [file], '3,1', 90)).rejects.toThrow(/all 3 pages/)
  })
  it('rotates only the specified pages relative to their old rotation', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().setRotation(degrees(270)); doc.addPage()
    const file = new File([Uint8Array.from(await doc.save())], 'input.pdf')
    const [out] = await runPdf('rotate-pdf', [file], '1', 180)
    expect((await load(out.blob)).getPages().map(page => page.getRotation().angle)).toEqual([90, 0])
  })
  it('crops existing visible boxes relative to each display rotation without changing contents', async () => {
    const doc = await PDFDocument.create()
    for (const angle of [0, 90, 180, 270, 0]) {
      const p = doc.addPage([200, 300])
      p.setCropBox(10, 20, 180, 260)
      p.setRotation(degrees(angle))
      p.drawText('Original content remains')
    }
    const file = new File([Uint8Array.from(await doc.save())], 'letter.pdf')
    const [out] = await runPdf('crop-pdf', [file], '1-4', 90, { top: 10, right: 20, bottom: 30, left: 40 })
    expect(out.name).toBe('letter-cropped.pdf')
    const exported = await load(out.blob)
    expect(exported.getPages().map(p => Object.values(p.getCropBox()))).toEqual([
      [50, 50, 120, 220], [20, 60, 140, 200], [30, 30, 120, 220], [40, 40, 140, 200], [10, 20, 180, 260],
    ])
    expect(exported.getPages().map(p => p.getRotation().angle)).toEqual([0, 90, 180, 270, 0])
    expect(exported.getPages().map(p => p.getMediaBox().width)).toEqual([200, 200, 200, 200, 200])
    const original = await load(file)
    expect(exported.getPage(0).node.Contents()?.toString()).toBe(original.getPage(0).node.Contents()?.toString())
  })
  it('crops all by default and rejects invalid or too-large margins', async () => {
    const file = await fixture('test.pdf', [100, 80])
    const margins = { top: 0, right: 10, bottom: 0, left: 5 }
    const [out] = await runPdf('crop-pdf', [file], '', 90, margins)
    expect((await load(out.blob)).getPages().map(p => p.getCropBox().width)).toEqual([85, 65])
    await expect(runPdf('crop-pdf', [file], '', 90, { ...margins, right: 75 })).rejects.toThrow(/page 2/)
    await expect(runPdf('crop-pdf', [file], '', 90, { ...margins, top: -1 })).rejects.toThrow(/non-negative margin/)
    await expect(runPdf('crop-pdf', [file], '', 90, { top: 0, right: 0, bottom: 0, left: 0 })).rejects.toThrow(/greater than zero/)
  })
  it('handles malformed documents without producing broken output', async () => {
    const file = new File(['not a document'], 'input.pdf', { type: 'application/pdf' })
    await expect(runPdf('rotate-pdf', [file], '', 90)).rejects.toThrow(/Could not open/)
  })
})

it('reads supported image headers and caps sizes before decode', () => {
  const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,6,64,0,0,3,132])
  expect(readImageSize(png)).toEqual([1600, 900])
  const jpeg = new Uint8Array([255,216,255,192,0,8,8,0,32,0,64,3,255,217])
  expect(readImageSize(jpeg)).toEqual([64, 32])
  const webp = new Uint8Array(30); webp.set(new TextEncoder().encode('RIFFxxxxWEBPVP8X')); webp[24]=99; webp[27]=199
  expect(readImageSize(webp)).toEqual([100, 200])
  expect(() => readImageSize(new Uint8Array(11))).toThrow()
  expect(() => assertImageSize(1600, 900)).not.toThrow()
  for (const pair of [[0,40],[1.3,40],[9000,3],[8000,8000]]) expect(() => assertImageSize(pair[0], pair[1])).toThrow()
  expect(stem('Example name.png')).toBe('Example-name')
})
