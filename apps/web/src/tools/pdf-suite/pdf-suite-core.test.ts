import { describe, expect, it } from 'vitest'
import { decodePDFRawStream, degrees, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { zipSync } from 'fflate'
import {
  createDocxFromPages,
  createPdfFromTable,
  createPptxFromPngSlides,
  createTextPdf,
  extractOfficeXmlText,
  extractSpreadsheetRowsFromXlsx,
  parsePageRange,
  textPagesToHtml,
  transformPdfPages,
} from './pdf-suite-core'
import { PageCopier } from './copy-pages'
import { serialToDate } from './office-read'
import { diffWords, pageRows } from './pdf-text'

describe('pdf-suite-core', () => {
  it('parses page ranges safely', () => {
    expect(parsePageRange('1, 3-5', 6)).toEqual([0, 2, 3, 4])
    expect(parsePageRange('3-1', 3)).toEqual([2, 1, 0])
    expect(() => parsePageRange('99', 3)).toThrow('between 1 and 3')
    expect(() => parsePageRange('1, oops', 3)).toThrow('Invalid page range')
    expect(() => parsePageRange('', 3)).toThrow('Enter a page range')
  })

  it('creates text PDFs and reverses/extracts pages locally', async () => {
    const pdf = await createTextPdf('Hello Paperclip PDF suite')
    const loaded = await PDFDocument.load(pdf)
    expect(loaded.getPageCount()).toBe(1)

    const d = await PDFDocument.create()
    d.addPage([200, 300])
    d.addPage([400, 300])
    const reversed = await transformPdfPages(await d.save(), 'pdf-reverse')
    const rDoc = await PDFDocument.load(reversed)
    expect(rDoc.getPage(0).getWidth()).toBe(400)
  })

  it('never downloads a success copy for unsupported or incomplete transformations', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const bytes = await doc.save()
    await expect(transformPdfPages(bytes, 'pdf-interleave')).rejects.toThrow('both PDF files')
    await expect(transformPdfPages(bytes, 'unimplemented-tool')).rejects.toThrow('not available')
    await expect(transformPdfPages(bytes, 'pdf-delete-pages', { range: '99' })).rejects.toThrow('between 1 and 1')
  })

  it('removes document information, dates, identifiers and XMP streams', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.setAuthor('Sensitive author')
    doc.setCreationDate(new Date('2020-01-01T00:00:00Z'))
    const xmp = doc.context.register(doc.context.stream('Sensitive XMP text'))
    doc.catalog.set(PDFName.of('Metadata'), xmp)
    const output = await transformPdfPages(await doc.save(), 'pdf-remove-metadata')
    const clean = await PDFDocument.load(output, { updateMetadata: false })
    expect(clean.context.trailerInfo.Info).toBeUndefined()
    expect(clean.context.trailerInfo.ID).toBeUndefined()
    expect(clean.catalog.get(PDFName.of('Metadata'))).toBeUndefined()
    expect(new TextDecoder('latin1').decode(output)).not.toContain('Sensitive XMP text')
    expect(clean.getCreationDate()).toBeUndefined()
    expect(clean.getAuthor()).toBeUndefined()
  })

  it('escapes PDF text when exporting HTML and keeps each page', () => {
    const html = textPagesToHtml(['<script>alert("x")</script>', 'A & B'])
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
    expect(html).toContain('Page 2')
    expect(html).toContain('A &amp; B')
    expect(html).not.toContain('<script>')
  })

  it('creates and safely parses DOCX, PPTX, and XLSX packages with ZIP-bomb guards', async () => {
    const docx = createDocxFromPages(['Page one text', 'Page two text'], 'Sample Title')
    const extracted = await extractOfficeXmlText(docx, 'docx')
    expect(extracted[0]).toContain('Sample Title')
    expect(extracted[0]).toContain('Page two text')

    const pptx = createPptxFromPngSlides([{ png: new Uint8Array([137, 80, 78, 71]), width: 800, height: 600 }])
    expect(pptx.byteLength).toBeGreaterThan(200)

    const enc = new TextEncoder()
    const xlsx = zipSync({
      'xl/sharedStrings.xml': enc.encode('<sst><si><t>Item</t></si><si><t>Amount</t></si></sst>'),
      'xl/worksheets/sheet1.xml': enc.encode('<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="inlineStr"><is><t>Pen</t></is></c><c><v>42</v></c></row></sheetData></worksheet>'),
    })
    const rows = await extractSpreadsheetRowsFromXlsx(xlsx)
    expect(rows).toEqual([['Item', 'Amount'], ['Pen', '42']])
    const tablePdf = await createPdfFromTable(rows, 'Budget')
    const loadedTable = await PDFDocument.load(tablePdf)
    expect(loadedTable.getPageCount()).toBe(1)
  })

  /** Everything readable in a saved PDF, including objects no page points at. */
  const allText = async (bytes: Uint8Array) => {
    const doc = await PDFDocument.load(bytes)
    return doc.context.enumerateIndirectObjects().map(([, object]) => object instanceof PDFRawStream
      ? new TextDecoder('latin1').decode(decodePDFRawStream(object).decode()) : object.toString()).join('\n')
      .replace(/<([0-9A-F]+)>/gi, (_, hex: string) => hex.replace(/../g, pair => String.fromCharCode(parseInt(pair, 16))))
  }
  /** Three pages, each named SECRETn. Page 2 is rotated and links to page 1. */
  const linked = async () => {
    const doc = await PDFDocument.create()
    for (let i = 1; i <= 3; i++) doc.addPage([600, 800]).drawText(`SECRET${i}`, { x: 40, y: 700 })
    const [first, second] = doc.getPages()
    second.setRotation(degrees(90))
    second.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], P: second.ref, Dest: [first.ref, 'Fit'] }))]))
    return doc.save()
  }

  it('leaves no trace of removed pages, even when a kept page links to them', async () => {
    const source = await linked()
    const kept = await allText(await transformPdfPages(source, 'pdf-delete-pages', { range: '1' }))
    expect(kept).toContain('SECRET2')
    expect(kept).not.toContain('SECRET1')

    const out = await PDFDocument.create()
    const copier = new PageCopier(out)
    for (const page of await copier.copy(await PDFDocument.load(source), [1])) out.addPage(page)
    copier.relink()
    expect(await allText(await out.save())).not.toMatch(/SECRET[13]/)
  })

  it('trims the sides you see, not the unrotated ones', async () => {
    const out = await PDFDocument.load(await transformPdfPages(await linked(), 'pdf-crop', { inset: { top: 10, right: 20, bottom: 30, left: 40 } }))
    expect(out.getPage(0).getCropBox()).toEqual({ x: 40, y: 30, width: 540, height: 760 })
    // Turned 90° clockwise: the visible top edge is the page's own left edge.
    expect(out.getPage(1).getCropBox()).toEqual({ x: 10, y: 40, width: 560, height: 740 })
  })

  it('rebuilds columns from position and compares word by word', () => {
    const at = (str: string, x: number, y: number) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10 })
    expect(pageRows([at('Name', 40, 700), at('Total', 240, 700), at('Ann', 40, 680), at('12', 240, 680)])).toEqual([['Name', 'Total'], ['Ann', '12']])
    expect(diffWords('pay 10 now', 'pay 20 now')).toEqual([{ kind: 'same', text: 'pay' }, { kind: 'removed', text: '10' }, { kind: 'added', text: '20' }, { kind: 'same', text: 'now' }])
    expect(serialToDate(45658, 'date')).toBe('2025-01-01')
  })

  it('signs a specific page at exact normalized coordinates and stamps only selected pages', async () => {
    const doc = await PDFDocument.create()
    for (let i = 1; i <= 3; i++) doc.addPage([400, 600]).drawText(`Page ${i}`, { x: 40, y: 540 })
    const source = await doc.save()
    // 1x1 transparent PNG
    const sigPng = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))
    const signed = await transformPdfPages(source, 'pdf-sign', {
      sigPng,
      sigPage: 2,
      sigRect: { x: 0.6, y: 0.75, w: 0.25, h: 0.1 },
    })
    const signedDoc = await PDFDocument.load(signed)
    expect(signedDoc.getPageCount()).toBe(3)
    const xobjCount = (pageIdx: number) => {
      const entry = signedDoc.getPage(pageIdx).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)
      return entry ? entry.keys().length : 0
    }
    expect(xobjCount(0)).toBe(0)
    expect(xobjCount(1)).toBe(1)
    expect(xobjCount(2)).toBe(0)

    const stamped = await transformPdfPages(source, 'pdf-watermark', {
      text: 'DRAFT',
      pages: '2',
      position: 'top-right',
      color: '#b42318',
      opacity: 0.4,
      rotation: 0,
    })
    const stampedRaw = await allText(stamped)
    expect(stampedRaw).toContain('DRAFT')
    const stampedDoc = await PDFDocument.load(stamped)
    expect(stampedDoc.getPageCount()).toBe(3)
    const p1Text = await allText(await transformPdfPages(stamped, 'pdf-delete-pages', { range: '2-3' }))
    expect(p1Text).not.toContain('DRAFT')
    const p2Text = await allText(await transformPdfPages(stamped, 'pdf-delete-pages', { range: '1,3' }))
    expect(p2Text).toContain('DRAFT')
  })
})
