import { inspectZip } from '../archive/archive-core'
import { decodeEntities, type Block, type Run } from './rich-doc'

type Xml = { tag: string; attrs: Record<string, string>; children: Xml[]; text: string }

/** Small reader for the machine-written XML inside Office files. Text sits in `#text` nodes. */
export function parseXml(source: string): Xml {
  const root: Xml = { tag: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  for (const match of source.matchAll(token)) {
    const top = stack.at(-1)!
    if (match[1] !== undefined) top.children.push({ tag: '#text', attrs: {}, children: [], text: match[1] })
    else if (match[2]) { if (stack.length > 1) stack.pop() }
    else if (match[3]) {
      const attrs: Record<string, string> = {}
      for (const attr of (match[4] ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[attr[1]] = decodeEntities(attr[2] ?? attr[3] ?? '')
      const node: Xml = { tag: match[3], attrs, children: [], text: '' }
      top.children.push(node)
      if (!match[5]) stack.push(node)
    } else if (match[6]) top.children.push({ tag: '#text', attrs: {}, children: [], text: decodeEntities(match[6]) })
  }
  return root
}
const child = (node: Xml | undefined, tag: string) => node?.children.find(item => item.tag === tag)
function all(node: Xml | undefined, tag: string, out: Xml[] = []): Xml[] {
  for (const item of node?.children ?? []) { if (item.tag === tag) out.push(item); else all(item, tag, out) }
  return out
}
const textOf = (node: Xml): string => node.tag === '#text' ? node.text : node.children.map(textOf).join('')

function openPackage(bytes: Uint8Array, kind: string) {
  let archive: ReturnType<typeof inspectZip>
  try { archive = inspectZip(new Uint8Array(bytes) as Uint8Array<ArrayBuffer>) }
  catch (cause) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error(`This is an older or password-protected Office file. Save it as an unprotected ${kind} and try again.`)
    throw new Error(`This is not a valid ${kind} file.${cause instanceof Error ? ` ${cause.message}` : ''}`)
  }
  const raw = async (path: string) => {
    const entry = archive.entries.find(item => item.path === path && !item.directory)
    return entry ? archive.extract(entry) : undefined
  }
  const xml = async (path: string) => { const data = await raw(path); return data && parseXml(new TextDecoder().decode(data)) }
  const relations = async (path: string) => {
    const at = path.lastIndexOf('/')
    const folder = path.slice(0, at)
    const rels = await xml(`${folder}/_rels/${path.slice(at + 1)}.rels`)
    return new Map(all(rels, 'Relationship').map(rel => {
      const target = rel.attrs.Target ?? ''
      const parts = target.startsWith('/') ? [] : folder.split('/')
      for (const step of target.split('/')) { if (step === '..') parts.pop(); else if (step && step !== '.') parts.push(step) }
      return [rel.attrs.Id, { path: parts.join('/'), type: rel.attrs.Type ?? '' }] as const
    }))
  }
  return { raw, xml, relations }
}

const on = (node: Xml | undefined) => !!node && !/^(0|false|off|none)$/.test(node.attrs['w:val'] ?? '')

export async function docxToBlocks(bytes: Uint8Array): Promise<Block[]> {
  const pack = openPackage(bytes, 'DOCX')
  const body = child(child(await pack.xml('word/document.xml'), 'w:document'), 'w:body')
  if (!body) throw new Error('This is not a valid DOCX file. It has no Word document inside.')
  const styles = new Map(all(await pack.xml('word/styles.xml'), 'w:style').map(style => [style.attrs['w:styleId'], style]))
  const numbering = await pack.xml('word/numbering.xml')
  const abstracts = new Map(all(numbering, 'w:abstractNum').map(item => [item.attrs['w:abstractNumId'], item]))
  const lists = new Map(all(numbering, 'w:num').map(item => [item.attrs['w:numId'], abstracts.get(child(item, 'w:abstractNumId')?.attrs['w:val'] ?? '')]))
  const relations = await pack.relations('word/document.xml')
  const counters = new Map<string, number>()
  const blocks: Block[] = []

  const headingOf = (id: string | undefined, depth = 0): number => {
    const style = id ? styles.get(id) : undefined
    const label = child(style, 'w:name')?.attrs['w:val'] ?? id ?? ''
    if (/^title$/i.test(label)) return 1
    const match = /^heading\s*([1-9])$/i.exec(label)
    if (match) return Math.min(6, Number(match[1]))
    const base = child(style, 'w:basedOn')?.attrs['w:val']
    return base && depth < 8 ? headingOf(base, depth + 1) : 0
  }
  const paragraph = async (node: Xml): Promise<{ runs: Run[]; blocks: Block[] }> => {
    const props = child(node, 'w:pPr')
    const runs: Run[] = []
    const extra: Block[] = []
    let pageBreak = on(child(props, 'w:pageBreakBefore'))
    const fields: boolean[] = [] // true while inside a field's code, such as PAGEREF
    const walk = async (item: Xml, format: Omit<Run, 'text'>): Promise<void> => {
      switch (item.tag) {
        case 'w:pPr': case 'w:del': case 'w:moveFrom': case 'mc:Fallback': case 'w:instrText': case 'w:delText': return
        case 'w:r': {
          const rpr = child(item, 'w:rPr')
          if (on(child(rpr, 'w:vanish'))) return
          const style = { bold: on(child(rpr, 'w:b')) || undefined, italic: on(child(rpr, 'w:i')) || undefined, strike: on(child(rpr, 'w:strike')) || undefined }
          for (const part of item.children) if (part.tag !== 'w:rPr') await walk(part, style)
          return
        }
        case 'w:fldChar': {
          const kind = item.attrs['w:fldCharType']
          if (kind === 'begin') fields.push(true); else if (kind === 'end') fields.pop(); else if (fields.length) fields[fields.length - 1] = false
          return
        }
        case 'w:t': if (!fields.includes(true)) runs.push({ ...format, text: textOf(item) }); return
        case 'w:tab': runs.push({ ...format, text: '\t' }); return
        case 'w:noBreakHyphen': runs.push({ ...format, text: '-' }); return
        case 'w:br': case 'w:cr': if (item.attrs['w:type'] === 'page') pageBreak = true; else runs.push({ ...format, text: '\n' }); return
        case 'a:blip': {
          const data = await pack.raw(relations.get(item.attrs['r:embed'] ?? '')?.path ?? '')
          if (data?.[0] === 0x89 && data[1] === 0x50) extra.push({ kind: 'image', bytes: data, type: 'png' })
          else if (data?.[0] === 0xff && data[1] === 0xd8) extra.push({ kind: 'image', bytes: data, type: 'jpeg' })
          return
        }
        default: for (const part of item.children) await walk(part, format)
      }
    }
    for (const item of node.children) await walk(item, {})
    const out: Block[] = pageBreak ? [{ kind: 'break' }] : []
    const styleId = child(props, 'w:pStyle')?.attrs['w:val']
    const level = headingOf(styleId)
    const num = child(props, 'w:numPr') ?? child(child(styles.get(styleId ?? ''), 'w:pPr'), 'w:numPr')
    const numId = child(num, 'w:numId')?.attrs['w:val']
    if (runs.some(run => run.text.trim())) {
      if (level) out.push({ kind: 'heading', level, runs })
      else if (num && numId && numId !== '0') {
        const depth = Number(child(num, 'w:ilvl')?.attrs['w:val'] ?? 0)
        const definition = lists.get(numId)?.children.find(item => item.tag === 'w:lvl' && Number(item.attrs['w:ilvl']) === depth)
        const key = `${numId}/${depth}`
        const count = (counters.get(key) ?? Number(child(definition, 'w:start')?.attrs['w:val'] ?? 1) - 1) + 1
        counters.set(key, count)
        for (const other of counters.keys()) if (other.startsWith(`${numId}/`) && Number(other.split('/')[1]) > depth) counters.delete(other)
        const format = child(definition, 'w:numFmt')?.attrs['w:val'] ?? 'bullet'
        out.push({ kind: 'item', runs, depth, ordered: format !== 'bullet' && format !== 'none', number: count })
      } else out.push({ kind: 'para', runs })
    }
    return { runs, blocks: [...out, ...extra] }
  }
  const walkBody = async (nodes: Xml[]) => {
    for (const node of nodes) {
      if (node.tag === 'w:p') blocks.push(...(await paragraph(node)).blocks)
      else if (node.tag === 'w:tbl') {
        const rows: Run[][][] = []
        for (const row of all(node, 'w:tr')) {
          const cells: Run[][] = []
          for (const cell of all(row, 'w:tc')) {
            const runs: Run[] = []
            for (const p of all(cell, 'w:p')) { const own = (await paragraph(p)).runs; if (runs.length && own.length) runs.push({ text: '\n' }); runs.push(...own) }
            cells.push(runs)
            for (let span = Number(child(child(cell, 'w:tcPr'), 'w:gridSpan')?.attrs['w:val'] ?? 1); span > 1; span--) cells.push([])
          }
          if (cells.length) rows.push(cells)
        }
        if (rows.length) blocks.push({ kind: 'table', rows })
      } else if (node.tag === 'w:sdt' || node.tag === 'w:sdtContent' || node.tag === 'w:ins') await walkBody(node.children)
    }
  }
  await walkBody(body.children)
  return blocks
}

/** Slide text in presentation order. */
export async function pptxToSlides(bytes: Uint8Array): Promise<{ lines: string[]; title: string }[]> {
  const pack = openPackage(bytes, 'PPTX')
  const order = all(await pack.xml('ppt/presentation.xml'), 'p:sldId')
  const relations = await pack.relations('ppt/presentation.xml')
  const slides: { lines: string[]; title: string }[] = []
  for (const item of order) {
    const slide = await pack.xml(relations.get(item.attrs['r:id'] ?? '')?.path ?? '')
    if (!slide) continue
    const lines: string[] = []
    let title = ''
    const read = (node: Xml) => all(node, 'a:p').map(p => {
      const walk = (part: Xml): string => part.tag === 'a:t' ? textOf(part) : part.tag === 'a:br' ? '\n' : part.children.map(walk).join('')
      return walk(p).trim()
    }).filter(Boolean)
    const visit = (node: Xml) => {
      for (const shape of node.children) {
        if (shape.tag === 'mc:Fallback') continue
        if (shape.tag !== 'p:sp' && shape.tag !== 'p:graphicFrame') { visit(shape); continue }
        const kind = all(shape, 'p:ph')[0]?.attrs.type
        if (!title && (kind === 'title' || kind === 'ctrTitle')) title = read(shape).join(' ')
        else if (shape.tag === 'p:graphicFrame') lines.push(...all(shape, 'a:tr').map(row => all(row, 'a:tc').map(cell => read(cell).join(' ')).join('  |  ')))
        else if (!/^(sldNum|dt|ftr)$/.test(kind ?? '')) lines.push(...read(shape))
      }
    }
    visit(slide)
    slides.push({ title, lines })
  }
  if (!slides.length) throw new Error('No slides found in this PPTX file.')
  return slides
}

const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])
export function serialToDate(serial: number, format: 'date' | 'time' | 'both', date1904 = false): string {
  // Excel counts a 29 February 1900 that never existed, hence the two epochs.
  const days = date1904 ? serial + 1462 : serial
  const stamp = new Date(Math.round((days - 25569 + (days < 60 ? 1 : 0)) * 86400) * 1000)
  if (!Number.isFinite(stamp.getTime())) return String(serial)
  const iso = stamp.toISOString()
  const time = iso.slice(11, iso.slice(17, 19) === '00' ? 16 : 19)
  return format === 'date' ? iso.slice(0, 10) : format === 'time' ? time : `${iso.slice(0, 10)} ${time}`
}

export async function xlsxToSheets(bytes: Uint8Array): Promise<{ name: string; rows: string[][] }[]> {
  const pack = openPackage(bytes, 'XLSX')
  const shared = all(await pack.xml('xl/sharedStrings.xml'), 'si').map(si => {
    const walk = (node: Xml): string => node.tag === 't' ? textOf(node) : node.tag === 'rPh' ? '' : node.children.map(walk).join('')
    return walk(si)
  })
  const styles = await pack.xml('xl/styles.xml')
  const custom = new Map(all(styles, 'numFmt').map(item => [Number(item.attrs.numFmtId), item.attrs.formatCode ?? '']))
  const kinds = all(all(styles, 'cellXfs')[0], 'xf').map((xf): 'date' | 'time' | 'both' | 'percent' | undefined => {
    const id = Number(xf.attrs.numFmtId ?? 0)
    if (id === 9 || id === 10) return 'percent'
    if (DATE_IDS.has(id)) return id === 22 ? 'both' : id >= 18 && id !== 22 ? 'time' : 'date'
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[(?![hms])[^\]]*\]/gi, '')
    if (/%/.test(code)) return 'percent'
    const date = /[yd]/i.test(code), time = /[hs]/i.test(code)
    return date && time ? 'both' : date ? 'date' : time ? 'time' : undefined
  })
  const workbook = await pack.xml('xl/workbook.xml')
  const relations = await pack.relations('xl/workbook.xml')
  const date1904 = /^(1|true)$/.test(all(workbook, 'workbookPr')[0]?.attrs.date1904 ?? '')
  const listed = all(workbook, 'sheet').filter(sheet => !/hidden/i.test(sheet.attrs.state ?? ''))
    .map(sheet => ({ name: sheet.attrs.name ?? 'Sheet', path: relations.get(sheet.attrs['r:id'] ?? '')?.path ?? '' }))
  const sheets: { name: string; rows: string[][] }[] = []
  for (const { name, path } of listed.length ? listed : [{ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' }]) {
    const xml = await pack.xml(path)
    const data = all(xml, 'sheetData')[0]
    if (!data) continue
    const rows: string[][] = []
    for (const row of all(data, 'row')) {
      const cells: string[] = []
      for (const cell of all(row, 'c')) {
        const letters = /^[A-Z]+/i.exec(cell.attrs.r ?? '')?.[0]
        const column = letters ? [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length
        if (column > 16383) continue
        while (cells.length < column) cells.push('')
        const raw = child(cell, 'v') ? textOf(child(cell, 'v')!) : ''
        const type = cell.attrs.t, kind = kinds[Number(cell.attrs.s ?? -1)]
        const number = Number(raw)
        cells[column] = type === 's' ? shared[number] ?? '' : type === 'inlineStr' ? all(cell, 't').map(textOf).join('')
          : type === 'b' ? raw === '1' ? 'TRUE' : 'FALSE' : type === 'str' || type === 'e' || !raw || !Number.isFinite(number) ? raw
            : kind === 'percent' ? `${+(number * 100).toFixed(2)}%` : kind ? serialToDate(number, kind, date1904) : String(Number(number.toPrecision(15)))
      }
      const at = Number(row.attrs.r)
      while (Number.isInteger(at) && rows.length < at - 1 && rows.length < 5000) rows.push([])
      rows.push(cells)
    }
    while (rows.length && !rows.at(-1)!.some(Boolean)) rows.pop()
    const first = rows.findIndex(row => row.some(Boolean))
    if (first >= 0) sheets.push({ name, rows: rows.slice(first) })
  }
  if (!sheets.length) throw new Error('This workbook has no visible cells to export.')
  return sheets
}
