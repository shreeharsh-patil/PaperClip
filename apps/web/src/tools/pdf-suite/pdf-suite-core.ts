import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, clip, degrees, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFPage } from 'pdf-lib'
import { angle, dimensions, toPdf } from '../pdf-studio/studio'
import { keepDetails, PageCopier } from './copy-pages'
import { docxToBlocks, pptxToSlides, xlsxToSheets } from './office-read'
import { loadPdf } from './pdf-errors'
import { createPptx } from './pptx-write'
import { blocksToDocx, blocksToPdf, columnWidths, markdownToBlocks, plainToBlocks, runsText, withTitle, type Block } from './rich-doc'
import { cleanText, TextPainter } from './text-painter'

export function parsePageRange(spec: string, total: number): number[] {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('The PDF has no pages.')
  if (!spec.trim()) throw new Error('Enter a page range.')
  const out: number[] = []
  for (const part of spec.split(',').map(s => s.trim())) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/)
    if (!m) throw new Error(`Invalid page range: ${part || '(empty)'}.`)
    const start = Number(m[1])
    const end = m[2] ? Number(m[2]) : start
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < 1 || start > total || end > total) {
      throw new Error(`Page numbers must be between 1 and ${total}.`)
    }
    const step = start <= end ? 1 : -1
    for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
      out.push(p - 1)
    }
  }
  return out
}

export function textPagesToHtml(pages: string[], title = 'PDF export'): string {
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const sections = pages.map((pageText, index) => `<section aria-label="Page ${index + 1}"><p>${escape(pageText).replace(/\n/g, '<br>\n')}</p></section>`)
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title></head><body>${sections.join('\n')}</body></html>`
}

/** Text to PDF. `markdown` reads headings, lists and emphasis; `plain` keeps every line and space as typed. */
export async function createTextPdf(text: string, title = 'Document', format: 'markdown' | 'plain' = 'markdown'): Promise<Uint8Array> {
  return (await blocksToPdf(format === 'plain' ? plainToBlocks(text) : markdownToBlocks(text), title)).bytes
}

export async function extractOfficeXmlText(zipBytes: Uint8Array, kind: 'docx' | 'pptx'): Promise<string[]> {
  if (kind === 'pptx') return (await pptxToSlides(zipBytes)).map((slide, i) => [`Slide ${i + 1}`, slide.title, ...slide.lines].filter(Boolean).join('\n'))
  const text = (await docxToBlocks(zipBytes)).map(block => block.kind === 'code' ? block.text : block.kind === 'table' ? block.rows.map(row => row.map(runsText).join('\t')).join('\n') : 'runs' in block ? runsText(block.runs) : '').join('\n')
  return [text.trim() || '(Empty document)']
}

export async function extractSpreadsheetRowsFromXlsx(zipBytes: Uint8Array): Promise<string[][]> {
  return (await xlsxToSheets(zipBytes))[0].rows
}

/** Landscape tables. Long cells wrap, wide sheets continue on further pages, and nothing is cut off. */
export async function createPdfFromTables(sheets: { name: string; rows: string[][] }[], title = 'Spreadsheet Export'): Promise<{ bytes: Uint8Array; pages: number; images: boolean }> {
  if (!sheets.some(sheet => sheet.rows.some(row => row.some(Boolean)))) throw new Error('No table rows to export.')
  const doc = await PDFDocument.create()
  doc.setTitle(title); doc.setProducer('Paperclip')
  const painter = await TextPainter.create(doc)
  const pageWidth = 841.89, pageHeight = 595.28, margin = 36, size = 9, leading = 12
  const usable = pageWidth - margin * 2
  const ink = rgb(.06, .09, .16), line = rgb(.8, .83, .87)
  for (const sheet of sheets) {
    const count = Math.max(0, ...sheet.rows.map(row => row.length))
    if (!count) continue
    const runs = sheet.rows.map(row => Array.from({ length: count }, (_, c) => [{ text: row[c] ?? '' }]))
    const natural = Array.from({ length: count }, (_, c) => Math.min(230, Math.max(36, ...sheet.rows.slice(0, 500).flatMap(row => (row[c] ?? '').split('\n').map(part => painter.width(cleanText(part), { size, bold: true }) + 10)))))
    const groups: number[][] = [[]]
    let used = 0
    natural.forEach((width, c) => {
      if (used + width > usable && groups.at(-1)!.length) { groups.push([]); used = 0 }
      groups.at(-1)!.push(c); used += width
    })
    for (const [part, columns] of groups.entries()) {
      const picked = runs.map(row => columns.map(c => row[c]))
      const total = columns.reduce((sum, c) => sum + natural[c], 0)
      const widths = total > usable * .7 || groups.length > 1 ? columns.map(c => natural[c] * Math.min(1.6, usable / total)) : columnWidths(picked, columns.length, Math.max(total, usable * .6), text => painter.width(cleanText(text), { size }))
      let page = doc.addPage([pageWidth, pageHeight]), y = pageHeight - margin
      const heading = [sheet.name, groups.length > 1 ? `columns ${part + 1} of ${groups.length}` : ''].filter(Boolean).join(' · ')
      if (heading) { await painter.draw(page, cleanText(heading), { x: margin, y: y - 9, size: 10, bold: true, color: ink }); y -= 20 }
      const cellLines = (text: string, width: number, bold: boolean) => cleanLines(text).flatMap(source => {
        const lines = ['']
        for (const word of source.match(/ +|[^ ]+/g) ?? []) {
          if (painter.width(lines.at(-1)! + word, { size, bold }) <= width) { lines[lines.length - 1] += word; continue }
          if (lines.at(-1)) lines.push('')
          if (word[0] === ' ') continue
          for (const char of word) { if (lines.at(-1) && painter.width(lines.at(-1)! + char, { size, bold }) > width) lines.push(''); lines[lines.length - 1] += char }
        }
        return lines
      })
      for (const [r, row] of picked.entries()) {
        const cells = row.map((cell, i) => cellLines(cell[0].text, widths[i] - 8, r === 0))
        const height = Math.max(1, ...cells.map(lines => lines.length))
        for (let from = 0; from < height;) {
          if (y - leading - 6 < margin || (from === 0 && y - height * leading - 6 < margin && height * leading < pageHeight / 2)) { page = doc.addPage([pageWidth, pageHeight]); y = pageHeight - margin }
          const fit = Math.max(1, Math.min(height - from, Math.floor((y - margin - 6) / leading)))
          const boxHeight = fit * leading + 6
          let x = margin
          for (const [i, lines] of cells.entries()) {
            page.drawRectangle({ x, y: y - boxHeight, width: widths[i], height: boxHeight, borderColor: line, borderWidth: .6, color: r === 0 ? rgb(.93, .96, 1) : undefined })
            for (let l = 0; l < fit; l++) await painter.draw(page, lines[from + l] ?? '', { x: x + 4, y: y - leading * (l + 1) + 1, size, bold: r === 0, color: ink })
            x += widths[i]
          }
          y -= boxHeight; from += fit
        }
      }
    }
  }
  return { bytes: await doc.save(), pages: doc.getPageCount(), images: painter.usedImages }
}
const cleanLines = (text: string) => text.split(/\r\n?|\n/).map(cleanText)

export async function createPdfFromTable(rows: string[][], title = 'Spreadsheet Export'): Promise<Uint8Array> {
  return (await createPdfFromTables([{ name: '', rows }], title)).bytes
}

/** Word document with one page break per source page. Pass an empty title to leave it out. */
export function createDocxFromPages(pages: string[], title = ''): Uint8Array {
  const blocks = pages.flatMap((page, i): Block[] => [...(i ? [{ kind: 'break' } as Block] : []), ...plainToBlocks(page)])
  return blocksToDocx(withTitle(blocks, title), title)
}

export function createPptxFromPngSlides(slides: { png: Uint8Array; width: number; height: number }[]): Uint8Array {
  return createPptx(slides.map(image => ({ image })))
}

/** Gives a page its own content list and resource tables, which some producers share between pages. */
function detach(page: PDFPage) {
  const contents = page.node.Contents()
  if (contents instanceof PDFArray) page.node.set(PDFName.Contents, contents.clone())
  const resources = page.node.Resources()?.clone()
  if (!resources) return
  for (const key of [PDFName.Font, PDFName.XObject, PDFName.ExtGState]) {
    const entry = resources.lookupMaybe(key, PDFDict)
    if (entry) resources.set(key, entry.clone())
  }
  page.node.set(PDFName.Resources, resources)
}

type Box = { x: number; y: number; width: number; height: number }
/** Moves the page edges. Content hidden by an earlier crop stays hidden instead of sliding into the new margin. */
function reframe(page: PDFPage, box: Box, visible = page.getCropBox()) {
  const media = page.getMediaBox()
  if (page.node.Contents() && (visible.x > media.x + .5 || visible.y > media.y + .5 || visible.width < media.width - .5 || visible.height < media.height - .5)) {
    const { context } = page.doc
    page.node.normalize()
    page.node.wrapContentStreams(
      context.register(context.contentStream([pushGraphicsState(), rectangle(visible.x, visible.y, visible.width, visible.height), clip(), endPath()])),
      context.register(context.contentStream([popGraphicsState()])),
    )
  }
  page.setMediaBox(box.x, box.y, box.width, box.height)
  page.setCropBox(box.x, box.y, box.width, box.height)
  for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(PDFName.of(key))
}

const SHEETS = { a4: [595.28, 841.89], letter: [612, 792] } as const

/** Places whole pages into sheet slots, upright and in proportion. */
async function impose(src: PDFDocument, sheets: { size: readonly [number, number]; slots: { page: number | null; box: Box }[] }[]) {
  // Page pictures cannot carry live fields, so bake their values in first.
  if (src.catalog.AcroForm()) { try { src.getForm().flatten() } catch { /* keep the page content as it is */ } }
  const out = await PDFDocument.create()
  const drawable = src.getPages().map((page, index) => ({ page, index })).filter(({ page }) => {
    const contents = page.node.Contents()
    return contents && !(contents instanceof PDFArray && !contents.size())
  })
  const embedded = await out.embedPages(drawable.map(item => item.page), drawable.map(({ page }) => {
    const box = page.getCropBox()
    return { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height }
  }))
  const byIndex = new Map(drawable.map((item, i) => [item.index, { picture: embedded[i], rotation: angle(item.page.getRotation().angle) }]))
  for (const sheet of sheets) {
    const target = out.addPage([...sheet.size])
    for (const { page, box } of sheet.slots) {
      const item = page === null ? undefined : byIndex.get(page)
      if (!item) continue
      const { picture, rotation } = item
      const [w, h] = dimensions({ x: 0, y: 0, width: picture.width, height: picture.height }, rotation)
      const scale = Math.min(box.width / w, box.height / h)
      const x = box.x + (box.width - w * scale) / 2, y = box.y + (box.height - h * scale) / 2
      target.drawPage(picture, {
        x: rotation === 180 || rotation === 270 ? x + w * scale : x, y: rotation === 90 || rotation === 180 ? y + h * scale : y,
        width: picture.width * scale, height: picture.height * scale, rotate: degrees(-rotation),
      })
    }
  }
  keepDetails(out, src)
  return out.save()
}

export type StampPosition =
  | 'top-left' | 'top-center' | 'top-right'
  | 'center-left' | 'center' | 'center-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right'

export type TransformOptions = {
  range?: string
  pages?: string
  text?: string
  footer?: string
  start?: number
  digits?: number
  margin?: number
  inset?: { top: number; right: number; bottom: number; left: number }
  oddEven?: 'odd' | 'even'
  targetSize?: 'a4' | 'letter'
  perSheet?: 2 | 4
  reverseSecond?: boolean
  secondBytes?: Uint8Array
  position?: StampPosition
  color?: string
  opacity?: number
  fontSize?: number
  rotation?: number
  sigPng?: Uint8Array
  sigPage?: number
  sigPosition?: 'left' | 'center' | 'right'
  sigRect?: { x: number; y: number; w: number; h: number }
}

function parseStampColor(hex: string | undefined, fallback: [number, number, number]) {
  if (!hex) return rgb(fallback[0], fallback[1], fallback[2])
  const clean = hex.trim().replace(/^#/, '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  if (!/^[0-9a-f]{6}$/i.test(full)) return rgb(fallback[0], fallback[1], fallback[2])
  return rgb(
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  )
}

function selectTargetPages(spec: string | undefined, total: number): Set<number> {
  const clean = (spec ?? '').trim().toLowerCase()
  if (!clean || clean === 'all') return new Set(Array.from({ length: total }, (_, i) => i))
  if (clean === 'odd') return new Set(Array.from({ length: total }, (_, i) => i).filter(i => i % 2 === 0))
  if (clean === 'even') return new Set(Array.from({ length: total }, (_, i) => i).filter(i => i % 2 === 1))
  if (clean === 'first') return new Set([0])
  if (clean === 'last') return new Set([total - 1])
  return new Set(parsePageRange(clean, total))
}

export const localDate = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

export async function transformPdfPages(bytes: Uint8Array, mode: string, opts: TransformOptions = {}): Promise<Uint8Array> {
  const src = await loadPdf(bytes)
  const count = src.getPageCount()
  const all = Array.from({ length: count }, (_, i) => i)
  const collect = async (order: { source: PDFDocument; index: number }[]) => {
    const out = await PDFDocument.create()
    const copier = new PageCopier(out)
    const copies = new Map<PDFDocument, PDFPage[]>()
    for (const source of new Set(order.map(item => item.source))) copies.set(source, await copier.copy(source, order.filter(item => item.source === source).map(item => item.index)))
    for (const { source } of order) out.addPage(copies.get(source)!.shift()!)
    copier.relink()
    keepDetails(out, src)
    return out.save({ updateFieldAppearances: false })
  }
  const pick = (indexes: number[]) => collect(indexes.map(index => ({ source: src, index })))
  const save = () => src.save({ updateFieldAppearances: false })

  if (mode === 'pdf-reverse') return pick(all.slice().reverse())

  if (mode === 'pdf-delete-pages' || mode === 'pdf-delete-blank') {
    const remove = new Set(parsePageRange(opts.range ?? '1', count))
    const keep = all.filter(i => !remove.has(i))
    if (!keep.length) throw new Error('Cannot delete all pages from a PDF.')
    return pick(keep)
  }

  if (mode === 'pdf-duplicate') {
    const extra = parsePageRange(opts.range ?? '1', count)
    return pick(all.flatMap(i => [i, ...extra.filter(copy => copy === i)]))
  }

  if (mode === 'pdf-extract-odd-even') {
    const indices = all.filter(i => i % 2 === (opts.oddEven === 'even' ? 1 : 0))
    if (!indices.length) throw new Error('This PDF has one page, so there are no even pages to extract.')
    return pick(indices)
  }

  if (mode === 'pdf-interleave') {
    if (!opts.secondBytes) throw new Error('Choose both PDF files to interleave.')
    const back = await loadPdf(opts.secondBytes)
    const backs = Array.from({ length: back.getPageCount() }, (_, i) => i)
    if (opts.reverseSecond) backs.reverse()
    return collect(Array.from({ length: Math.max(count, backs.length) }, (_, i) => [
      ...(i < count ? [{ source: src, index: i }] : []), ...(i < backs.length ? [{ source: back, index: backs[i] }] : []),
    ]).flat())
  }

  if (mode === 'pdf-n-up') {
    const per = opts.perSheet ?? 2
    const [short, long] = SHEETS[opts.targetSize ?? 'a4']
    const first = src.getPage(0)
    const [w, h] = dimensions(first.getCropBox(), angle(first.getRotation().angle))
    const wide = w > h
    // Two portrait pages sit side by side on a landscape sheet; four keep the page's own shape.
    const landscape = per === 2 ? !wide : wide
    const [sheetW, sheetH] = landscape ? [long, short] : [short, long]
    const cols = per === 4 || landscape ? 2 : 1, rows = per / cols, gap = 18
    const cellW = (sheetW - gap * (cols + 1)) / cols, cellH = (sheetH - gap * (rows + 1)) / rows
    return impose(src, Array.from({ length: Math.ceil(count / per) }, (_, s) => ({
      size: [sheetW, sheetH] as const,
      slots: Array.from({ length: per }, (_, k) => ({
        page: s * per + k < count ? s * per + k : null,
        box: { x: gap + (k % cols) * (cellW + gap), y: sheetH - (Math.floor(k / cols) + 1) * (cellH + gap), width: cellW, height: cellH },
      })),
    })))
  }

  if (mode === 'pdf-booklet') {
    const padded = Math.ceil(count / 4) * 4
    const [short, long] = SHEETS[opts.targetSize ?? 'a4']
    const half = long / 2, inset = 14
    return impose(src, Array.from({ length: padded / 2 }, (_, side) => {
      const pair = side % 2 ? [side, padded - 1 - side] : [padded - 1 - side, side]
      return { size: [long, short] as const, slots: pair.map((page, k) => ({ page: page < count ? page : null, box: { x: k * half + inset, y: inset, width: half - inset * 2, height: short - inset * 2 } })) }
    }))
  }

  if (mode === 'pdf-crop') {
    const inset = opts.inset ?? { top: opts.margin ?? 36, right: opts.margin ?? 36, bottom: opts.margin ?? 36, left: opts.margin ?? 36 }
    if (Object.values(inset).some(value => !Number.isFinite(value) || value < 0)) throw new Error('Enter trim amounts of 0 pt or more.')
    if (!Object.values(inset).some(Boolean)) throw new Error('Enter how much to trim from at least one side.')
    for (const [i, page] of src.getPages().entries()) {
      const box = page.getCropBox(), rotation = angle(page.getRotation().angle)
      const [w, h] = dimensions(box, rotation)
      if (w - inset.left - inset.right < 20 || h - inset.top - inset.bottom < 20) throw new Error(`Page ${i + 1} is only ${Math.round(w)} × ${Math.round(h)} pt, so that trim would leave nothing. Use smaller amounts.`)
      const a = toPdf(box, rotation, inset.left, inset.top), b = toPdf(box, rotation, w - inset.right, h - inset.bottom)
      page.setCropBox(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y))
    }
    return save()
  }

  if (mode === 'pdf-margins') {
    const delta = opts.margin ?? 36
    if (!Number.isFinite(delta) || delta <= 0 || delta > 720) throw new Error('Enter a margin between 1 and 720 pt.')
    for (const page of src.getPages()) {
      detach(page)
      const box = page.getCropBox()
      reframe(page, { x: box.x - delta, y: box.y - delta, width: box.width + delta * 2, height: box.height + delta * 2 })
    }
    return save()
  }

  if (mode === 'pdf-resize') {
    const [short, long] = SHEETS[opts.targetSize ?? 'a4']
    for (const page of src.getPages()) {
      detach(page)
      let box = page.getCropBox()
      // Same orientation as the page itself; width and height here are before /Rotate.
      const [w, h] = box.width > box.height ? [long, short] : [short, long]
      const scale = Math.min(w / box.width, h / box.height)
      if (page.node.Contents()) page.scaleContent(scale, scale)
      page.scaleAnnotations(scale, scale)
      const media = page.getMediaBox()
      page.setMediaBox(media.x * scale, media.y * scale, media.width * scale, media.height * scale)
      box = { x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale }
      reframe(page, { x: box.x - (w - box.width) / 2, y: box.y - (h - box.height) / 2, width: w, height: h }, box)
    }
    return save()
  }

  if (mode === 'pdf-watermark' || mode === 'pdf-header-footer' || mode === 'pdf-add-date' || mode === 'pdf-bates') {
    const painter = await TextPainter.create(src)
    const label = cleanText(opts.text ?? (mode === 'pdf-add-date' ? localDate() : mode === 'pdf-bates' ? 'DOC-' : mode === 'pdf-watermark' ? 'CONFIDENTIAL' : '')).trim()
    const footer = cleanText(opts.footer ?? 'Page {page} of {total}').trim()
    const first = opts.start ?? 1, digits = opts.digits ?? 4
    if (mode === 'pdf-header-footer' ? !label && !footer : mode !== 'pdf-bates' && !label) throw new Error('Enter the text to add.')
    if (mode === 'pdf-bates' && (!Number.isInteger(first) || first < 0 || !Number.isInteger(digits) || digits < 1 || digits > 12)) throw new Error('Use a whole starting number and 1–12 digits.')
    const targets = selectTargetPages(opts.pages, count)
    const textColor = parseStampColor(opts.color, mode === 'pdf-watermark' ? [.5, .5, .5] : [.15, .16, .18])
    const alpha = Math.max(.08, Math.min(1, opts.opacity ?? (mode === 'pdf-watermark' ? .32 : 1)))
    const pos: StampPosition = opts.position ?? (mode === 'pdf-watermark' ? 'center' : mode === 'pdf-bates' ? 'bottom-right' : 'bottom-left')
    for (const [i, page] of src.getPages().entries()) {
      if (!targets.has(i)) continue
      detach(page)
      const box = page.getCropBox(), rotation = angle(page.getRotation().angle)
      const [w, h] = dimensions(box, rotation)
      const edge = Math.min(40, w * .07)
      const fit = (value: string, size: number) => Math.min(size, size * (w - edge * 2) / Math.max(1, painter.width(value, { size, bold: true })))
      const placeAt = async (value: string, where: StampPosition, baseSize: number) => {
        const style = { size: fit(value, baseSize), bold: true }
        const tw = painter.width(value, style)
        const left = where.endsWith('right') ? w - edge - tw : where.endsWith('left') ? edge : (w - tw) / 2
        const top = where.startsWith('top') ? Math.max(edge, 24) + style.size * .3 : where.startsWith('bottom') ? h - Math.max(20, edge * .6) : (h + style.size * .35) / 2
        await painter.draw(page, value, { ...style, ...toPdf(box, rotation, left, top), rotate: rotation, color: textColor, opacity: alpha })
      }
      const fill = (value: string) => value.replace(/\{page\}/gi, String(i + 1)).replace(/\{total\}/gi, String(count))
      if (mode === 'pdf-watermark') {
        const customAngle = opts.rotation !== undefined && Number.isFinite(opts.rotation) ? opts.rotation : undefined
        const slopeRad = customAngle !== undefined ? (customAngle * Math.PI) / 180 : Math.atan2(h, w)
        const slopeDeg = customAngle !== undefined ? customAngle : (slopeRad * 180) / Math.PI
        const baseSize = opts.fontSize && Number.isFinite(opts.fontSize) && opts.fontSize >= 8
          ? opts.fontSize
          : Math.min(96, Math.hypot(w, h) * .66 / Math.max(.1, painter.width(label, { size: 1, bold: true })))
        const tw = painter.width(label, { size: baseSize, bold: true })
        const cx = pos.endsWith('left') ? Math.max(edge + tw / 2, w * .22) : pos.endsWith('right') ? Math.min(w - edge - tw / 2, w * .78) : w / 2
        const cy = pos.startsWith('top') ? Math.max(edge + baseSize, h * .18) : pos.startsWith('bottom') ? Math.min(h - edge - baseSize, h * .82) : h / 2
        const half = tw / 2, rise = baseSize * .35
        const left = cx - Math.cos(slopeRad) * half + Math.sin(slopeRad) * rise
        const top = cy + Math.sin(slopeRad) * half + Math.cos(slopeRad) * rise
        await painter.draw(page, label, { size: baseSize, bold: true, ...toPdf(box, rotation, left, top), rotate: rotation + slopeDeg, color: textColor, opacity: alpha })
      } else if (mode === 'pdf-header-footer') {
        if (label) await placeAt(fill(label), 'top-left', opts.fontSize ?? 10)
        if (footer) await placeAt(fill(footer), 'bottom-right', opts.fontSize ?? 10)
      } else if (mode === 'pdf-bates') await placeAt(`${label}${String(first + i).padStart(digits, '0')}`, pos, opts.fontSize ?? 11)
      else await placeAt(label, pos, opts.fontSize ?? 11)
    }
    return save()
  }

  if (mode === 'pdf-sign') {
    if (!opts.sigPng) throw new Error('Draw your signature first.')
    const number = opts.sigPage ?? count
    if (!Number.isInteger(number) || number < 1 || number > count) throw new Error(`Choose a page between 1 and ${count}.`)
    const png = await src.embedPng(opts.sigPng)
    const page = src.getPage(number - 1)
    detach(page)
    const box = page.getCropBox(), rotation = angle(page.getRotation().angle)
    const [w, h] = dimensions(box, rotation)
    if (opts.sigRect) {
      const rw = Math.max(.02, Math.min(1, opts.sigRect.w)) * w
      const rh = Math.max(.015, Math.min(1, opts.sigRect.h)) * h
      const left = Math.max(0, Math.min(w - rw, opts.sigRect.x * w))
      const top = Math.max(0, Math.min(h - rh, opts.sigRect.y * h))
      page.drawImage(png, { ...toPdf(box, rotation, left, top + rh), width: rw, height: rh, rotate: degrees(rotation) })
      return save()
    }
    const scale = Math.min(190 / png.width, 80 / png.height, w * .45 / png.width, h * .2 / png.height)
    const width = png.width * scale, height = png.height * scale, edge = Math.min(50, w * .08)
    const left = opts.sigPosition === 'right' ? w - edge - width : opts.sigPosition === 'center' ? (w - width) / 2 : edge
    page.drawImage(png, { ...toPdf(box, rotation, left, h - edge), width, height, rotate: degrees(rotation) })
    return save()
  }

  if (mode === 'pdf-redact') {
    throw new Error('Use the redaction workspace to rebuild every page as a flattened image PDF.')
  }

  if (mode === 'pdf-remove-metadata') {
    // Delete the information dictionary and XMP streams, including orphaned
    // references, instead of replacing a subset of fields with empty strings.
    const info = src.context.trailerInfo.Info
    if (info instanceof PDFRef) src.context.delete(info)
    delete src.context.trailerInfo.Info
    delete src.context.trailerInfo.ID
    const metadataKey = PDFName.of('Metadata')
    const metadataRefs: PDFRef[] = []
    for (const [, object] of src.context.enumerateIndirectObjects()) {
      const dict = object instanceof PDFDict ? object : object instanceof PDFStream ? object.dict : null
      if (!dict) continue
      const metadata = dict.get(metadataKey)
      if (metadata instanceof PDFRef) metadataRefs.push(metadata)
      dict.delete(metadataKey)
    }
    metadataRefs.forEach(ref => src.context.delete(ref))
    return src.save()
  }

  if (mode === 'pdf-flatten') {
    const form = src.catalog.AcroForm()
    if (form?.has(PDFName.of('XFA'))) throw new Error('This is an XFA form, which cannot be flattened here.')
    if (!form || !src.getForm().getFields().length) throw new Error('This PDF has no form fields to flatten.')
    try { src.getForm().flatten() }
    catch { throw new Error('One of the form fields has no visible appearance or uses characters this tool cannot draw, so the form was not flattened.') }
    return save()
  }

  throw new Error('This PDF operation is not available in this workspace.')
}
