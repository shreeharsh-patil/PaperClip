import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFString, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import { angle, dimensions } from '../pdf-studio/studio'

const key = (value: string) => PDFName.of(value)
const label = (value: PDFObject | undefined) => value instanceof PDFName ? value.decodeText() : ''

const PAPER: [string, number, number][] = [['A3', 841.89, 1190.55], ['A4', 595.28, 841.89], ['A5', 419.53, 595.28], ['Letter', 612, 792], ['Legal', 612, 1008], ['Tabloid', 792, 1224]]
export type PageSize = { page: number; width: number; height: number; rotation: number; orientation: string; paper: string }
/** Sizes as displayed: after the crop box and page rotation are applied. */
export function pageSizes(doc: PDFDocument): PageSize[] {
  return doc.getPages().map((page, i) => {
    const rotation = angle(page.getRotation().angle)
    const [width, height] = dimensions(page.getCropBox(), rotation)
    const paper = PAPER.find(([, w, h]) => Math.abs(Math.min(width, height) - w) < 2 && Math.abs(Math.max(width, height) - h) < 2)?.[0] ?? 'Custom'
    return { page: i + 1, width, height, rotation, orientation: Math.abs(width - height) < 1 ? 'Square' : width > height ? 'Landscape' : 'Portrait', paper }
  })
}

/** Visits a page's resources and those of the form XObjects and patterns inside it. */
function visitResources(doc: PDFDocument, resources: PDFDict | undefined, visit: (resources: PDFDict) => void, seen = new Set<PDFDict>()) {
  if (!resources || seen.has(resources)) return
  seen.add(resources); visit(resources)
  for (const group of ['XObject', 'Pattern']) {
    const entries = doc.context.lookup(resources.get(key(group)))
    if (!(entries instanceof PDFDict)) continue
    for (const [, value] of entries.entries()) {
      const object = doc.context.lookup(value)
      const dict = object instanceof PDFStream ? object.dict : undefined
      const nested = dict && doc.context.lookup(dict.get(key('Resources')))
      if (nested instanceof PDFDict) visitResources(doc, nested, visit, seen)
    }
  }
}
const pageResources = (doc: PDFDocument) => doc.getPages().map(page => page.node.Resources())

export type FontInfo = { name: string; type: string; embedded: string; encoding: string; pages: number[] }
export function listFonts(doc: PDFDocument): FontInfo[] {
  const fonts = new Map<PDFDict, FontInfo>()
  pageResources(doc).forEach((resources, i) => visitResources(doc, resources, current => {
    const entries = doc.context.lookup(current.get(key('Font')))
    if (!(entries instanceof PDFDict)) return
    for (const [, value] of entries.entries()) {
      const font = doc.context.lookup(value)
      if (!(font instanceof PDFDict)) continue
      const known = fonts.get(font)
      if (known) { if (!known.pages.includes(i + 1)) known.pages.push(i + 1); continue }
      const descendants = doc.context.lookup(font.get(key('DescendantFonts')))
      const inner = descendants instanceof PDFArray ? doc.context.lookup(descendants.get(0)) : undefined
      const real = inner instanceof PDFDict ? inner : font
      const descriptor = doc.context.lookup(real.get(key('FontDescriptor')))
      const subtype = label(font.get(key('Subtype')))
      const program = descriptor instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some(name => descriptor.has(key(name)))
      const base = label(font.get(key('BaseFont'))) || (subtype === 'Type3' ? '(drawn in the PDF)' : '(unnamed)')
      const encoding = doc.context.lookup(font.get(key('Encoding')))
      fonts.set(font, {
        name: base.replace(/^[A-Z]{6}\+/, ''), type: subtype + (inner instanceof PDFDict ? ` / ${label(inner.get(key('Subtype')))}` : ''),
        embedded: subtype === 'Type3' ? 'Yes' : program ? /^[A-Z]{6}\+/.test(base) ? 'Yes, subset' : 'Yes' : 'No',
        encoding: encoding instanceof PDFName ? encoding.decodeText() : encoding instanceof PDFDict ? 'Custom' : encoding instanceof PDFStream ? 'Embedded CMap' : 'Built-in', pages: [i + 1],
      })
    }
  }))
  return [...fonts.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function streamText(doc: PDFDocument, value: PDFObject | undefined): string {
  const object = doc.context.lookup(value)
  if (object instanceof PDFArray) return object.asArray().map(item => streamText(doc, item)).join('\n')
  if (!(object instanceof PDFRawStream)) return ''
  try { return new TextDecoder('latin1').decode(decodePDFRawStream(object).decode()) } catch { return '' }
}

export type ColorUse = { space: string; where: string; pages: number[] }
export function listColorSpaces(doc: PDFDocument): ColorUse[] {
  const found = new Map<string, ColorUse>()
  const name = (value: PDFObject | undefined): string => {
    const space = doc.context.lookup(value)
    if (space instanceof PDFName) return ({ G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed' } as Record<string, string>)[space.decodeText()] ?? space.decodeText()
    if (!(space instanceof PDFArray)) return ''
    const type = label(doc.context.lookup(space.get(0)))
    if (type === 'ICCBased') {
      const profile = doc.context.lookup(space.get(1))
      const n = profile instanceof PDFStream ? doc.context.lookup(profile.dict.get(key('N'))) : undefined
      return `ICCBased (${({ 1: 'gray', 3: 'RGB', 4: 'CMYK' } as Record<number, string>)[n instanceof PDFNumber ? n.asNumber() : 0] ?? 'unknown'})`
    }
    if (type === 'Indexed') return `Indexed (${name(space.get(1))})`
    if (type === 'Separation') return `Separation (${label(doc.context.lookup(space.get(1)))})`
    return type
  }
  const note = (space: string, where: string, page: number) => {
    if (!space || space === 'Pattern') return
    const id = `${space}|${where}`, use = found.get(id)
    if (!use) found.set(id, { space, where, pages: [page] }); else if (!use.pages.includes(page)) use.pages.push(page)
  }
  const operators = (source: string, page: number) => {
    // Strings can contain anything that looks like an operator, so drop them first.
    const code = source.replace(/BI\b[\s\S]*?\bEI\b/g, ' ').replace(/\\[()\\]/g, '').replace(/\((?:[^()]|\([^()]*\))*\)/g, '()').replace(/%[^\r\n]*/g, '')
    if (/[\d.]\s+(?:rg|RG)(?=\s|$)/.test(code)) note('DeviceRGB', 'Text and shapes', page)
    if (/[\d.]\s+(?:g|G)(?=\s|$)/.test(code)) note('DeviceGray', 'Text and shapes', page)
    if (/[\d.]\s+(?:k|K)(?=\s|$)/.test(code)) note('DeviceCMYK', 'Text and shapes', page)
    for (const match of code.matchAll(/\/(Device(?:Gray|RGB|CMYK))\s+(?:cs|CS)(?=\s|$)/g)) note(match[1], 'Text and shapes', page)
  }
  doc.getPages().forEach((page, i) => {
    operators(streamText(doc, page.node.get(PDFName.Contents)), i + 1)
    visitResources(doc, page.node.Resources(), resources => {
      const spaces = doc.context.lookup(resources.get(key('ColorSpace')))
      if (spaces instanceof PDFDict) for (const [, value] of spaces.entries()) note(name(value), 'Text and shapes', i + 1)
      const objects = doc.context.lookup(resources.get(key('XObject')))
      if (objects instanceof PDFDict) for (const [, value] of objects.entries()) {
        const object = doc.context.lookup(value)
        if (!(object instanceof PDFStream)) continue
        if (label(object.dict.get(key('Subtype'))) === 'Image') note(object.dict.get(key('ImageMask'))?.toString() === 'true' ? '' : name(object.dict.get(key('ColorSpace'))) || 'Set by the image file', 'Images', i + 1)
        else operators(streamText(doc, value), i + 1)
      }
    })
  })
  return [...found.values()]
}

export type SizePart = { name: string; bytes: number; count: number }
export function sizeBreakdown(doc: PDFDocument, fileSize: number): SizePart[] {
  const kinds = new Map<PDFObject, string>()
  const mark = (value: PDFObject | undefined, kind: string) => { const object = doc.context.lookup(value); if (object && !kinds.has(object)) kinds.set(object, kind); return object }
  for (const page of doc.getPages()) {
    const contents = mark(page.node.get(PDFName.Contents), 'Page content')
    if (contents instanceof PDFArray) contents.asArray().forEach(item => mark(item, 'Page content'))
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFDict ? object : undefined
    if (!dict) continue
    for (const name of ['FontFile', 'FontFile2', 'FontFile3', 'ToUnicode']) if (dict.has(key(name))) mark(dict.get(key(name)), 'Fonts')
    if (label(dict.get(key('Type'))) === 'Filespec') { const files = doc.context.lookup(dict.get(key('EF'))); if (files instanceof PDFDict) files.values().forEach(value => mark(value, 'Attachments')) }
  }
  const parts = new Map<string, SizePart>()
  let streams = 0
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue
    const type = label(object.dict.get(key('Type'))), subtype = label(object.dict.get(key('Subtype')))
    const kind = subtype === 'Image' ? 'Images' : kinds.get(object) ?? (type === 'Metadata' ? 'Metadata' : subtype === 'Form' ? 'Page content' : type === 'EmbeddedFile' ? 'Attachments' : 'Other data')
    const part = parts.get(kind) ?? { name: kind, bytes: 0, count: 0 }
    part.bytes += object.contents.length; part.count++; parts.set(kind, part); streams += object.contents.length
  }
  return [...parts.values(), { name: 'Structure and page objects', bytes: Math.max(0, fileSize - streams), count: 0 }].sort((a, b) => b.bytes - a.bytes)
}

export function structureSummary(doc: PDFDocument, bytes: Uint8Array): [string, string][] {
  const { catalog, context } = doc
  let objects = 0, streams = 0
  for (const [, object] of context.enumerateIndirectObjects()) { objects++; if (object instanceof PDFStream) streams++ }
  const get = (name: string) => context.lookup(catalog.get(key(name)))
  const countOutline = (node: PDFObject | undefined, seen = new Set<PDFObject>()): number => {
    let total = 0
    for (let item = node instanceof PDFDict ? context.lookup(node.get(key('First'))) : undefined; item instanceof PDFDict && !seen.has(item); item = context.lookup(item.get(key('Next')))) { seen.add(item); total += 1 + countOutline(item, seen) }
    return total
  }
  const annotations = new Map<string, number>()
  for (const page of doc.getPages()) for (const item of page.node.Annots()?.asArray() ?? []) {
    const annotation = context.lookup(item)
    const kind = annotation instanceof PDFDict ? label(annotation.get(key('Subtype'))) || 'Unknown' : ''
    if (kind) annotations.set(kind, (annotations.get(kind) ?? 0) + 1)
  }
  const names = get('Names'), form = get('AcroForm'), marked = get('MarkInfo')
  const text = new TextDecoder('latin1').decode(bytes)
  const fields = form instanceof PDFDict ? form.has(key('XFA')) ? 'XFA form' : `${doc.getForm().getFields().length} fields` : 'None'
  const opens = context.lookup(catalog.get(key('OpenAction')))
  const script = names instanceof PDFDict && names.has(key('JavaScript')) || opens instanceof PDFDict && label(opens.get(key('S'))) === 'JavaScript'
  return [
    ['Pages', String(doc.getPageCount())], ['Objects', String(objects)], ['Streams', String(streams)],
    ['Bookmarks', String(countOutline(get('Outlines')))], ['Form', fields],
    ['Annotations', [...annotations].map(([kind, n]) => `${kind} × ${n}`).join(', ') || 'None'],
    ['Tagged for accessibility', marked instanceof PDFDict && marked.get(key('Marked'))?.toString() === 'true' ? 'Yes' : 'No'],
    ['Document language', (value => value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : 'Not set')(get('Lang'))],
    ['Layers', get('OCProperties') instanceof PDFDict ? 'Yes' : 'No'], ['Document JavaScript', script ? 'Yes' : 'No'],
    ['Fast web view', /\/Linearized\s/.test(text.slice(0, 1024)) ? 'Yes' : 'No'],
    ['Saved revisions', String(Math.max(1, (text.match(/%%EOF/g)?.length ?? 1) - (/\/Linearized\s/.test(text.slice(0, 1024)) ? 1 : 0)))],
  ]
}

export function versionInfo(doc: PDFDocument, bytes: Uint8Array): [string, string][] {
  const header = /%PDF-(\d+\.\d+)/.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 1024)))?.[1] ?? 'Unknown'
  const override = label(doc.context.lookup(doc.catalog.get(key('Version'))))
  const metadata = doc.context.lookup(doc.catalog.get(key('Metadata')))
  const xmp = metadata instanceof PDFRawStream ? streamText(doc, doc.catalog.get(key('Metadata'))) : ''
  const field = (name: string) => new RegExp(`${name}(?:>|=["'])\\s*([\\w.-]+)`).exec(xmp)?.[1]
  const part = field('pdfaid:part'), ua = field('pdfuaid:part')
  const effective = override && Number(override) > Number(header) ? override : header
  const released: Record<string, string> = { '1.0': '1993', '1.1': '1996', '1.2': '1996', '1.3': '2000', '1.4': '2001', '1.5': '2003', '1.6': '2004', '1.7': '2006 (ISO 32000-1 in 2008)', '2.0': '2017 (ISO 32000-2)' }
  return [
    ['PDF version', effective], ['Version in file header', header], ['Version set in catalog', override || 'Not set'], ['Introduced', released[effective] ?? 'Unknown'],
    ['Claims PDF/A', part ? `PDF/A-${part}${(field('pdfaid:conformance') ?? '').toLowerCase()}` : 'No'], ['Claims PDF/UA', ua ? `PDF/UA-${ua}` : 'No'],
  ]
}
