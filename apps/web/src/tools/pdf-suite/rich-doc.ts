import { marked, type Token, type Tokens } from 'marked'
import { PDFDocument, rgb } from 'pdf-lib'
import { zipSync } from 'fflate'
import { cleanText, TextPainter, type TextStyle } from './text-painter'

/** One shared document shape: Markdown, HTML and DOCX read into it, PDF and DOCX are written from it. */
export type Run = { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean }
export type Block =
  | { kind: 'heading'; level: number; runs: Run[] }
  | { kind: 'para'; runs: Run[]; tight?: boolean }
  | { kind: 'item'; runs: Run[]; depth: number; ordered: boolean; number: number }
  | { kind: 'quote'; runs: Run[] }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: Run[][][] }
  | { kind: 'image'; bytes: Uint8Array; type: 'png' | 'jpeg' }
  | { kind: 'rule' }
  | { kind: 'break' }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', euro: '€', pound: '£', trade: '™', times: '×', deg: '°' }
/** Decodes once, left to right, so `&amp;lt;` stays the literal text `&lt;`. */
export function decodeEntities(text: string) {
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex?: string, decimal?: string, named?: string) => {
    if (named) return NAMED[named] ?? whole
    const code = hex ? parseInt(hex, 16) : Number(decimal)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

export const runsText = (runs: Run[]) => runs.map(run => run.text).join('')
const mergeRuns = (runs: Run[]) => runs.reduce<Run[]>((out, run) => {
  const last = out.at(-1)
  if (last && last.bold === run.bold && last.italic === run.italic && last.code === run.code && last.strike === run.strike) last.text += run.text
  else if (run.text) out.push({ ...run })
  return out
}, [])

export function plainToBlocks(text: string): Block[] {
  return text.replace(/\r\n?/g, '\n').split('\f').flatMap((page, index) => [
    ...(index ? [{ kind: 'break' } as Block] : []),
    ...page.split('\n').map((line): Block => ({ kind: 'para', runs: [{ text: line }], tight: true })),
  ])
}

export function markdownToBlocks(source: string): Block[] {
  const blocks: Block[] = []
  const inline = (tokens: Token[] | undefined, style: Omit<Run, 'text'> = {}): Run[] => (tokens ?? []).flatMap((token): Run[] => {
    switch (token.type) {
      case 'strong': return inline(token.tokens, { ...style, bold: true })
      case 'em': return inline(token.tokens, { ...style, italic: true })
      case 'del': return inline(token.tokens, { ...style, strike: true })
      case 'codespan': return [{ ...style, code: true, text: decodeEntities(token.text) }]
      case 'br': return [{ ...style, text: '\n' }]
      case 'link': {
        const runs = inline(token.tokens, style)
        return runsText(runs) === token.href || token.href.startsWith('#') || `mailto:${runsText(runs)}` === token.href ? runs : [...runs, { ...style, text: ` (${token.href})` }]
      }
      case 'image': return [{ ...style, italic: true, text: `[Image: ${token.text || token.href}]` }]
      case 'html': return /^<br\s*\/?>/i.test(token.raw) ? [{ ...style, text: '\n' }] : []
      case 'checkbox': return []
      default: return 'tokens' in token && token.tokens ? inline(token.tokens, style)
        : [{ ...style, text: decodeEntities('text' in token ? String(token.text) : token.raw).replace(/\n/g, ' ') }]
    }
  })
  const list = (token: Tokens.List, depth: number) => {
    token.items.forEach((item, index) => {
      const own = item.tokens.filter(child => child.type !== 'list')
      const runs = mergeRuns(own.flatMap((child, i) => [...(i && child.type === 'paragraph' ? [{ text: '\n' }] : []), ...inline('tokens' in child && child.tokens ? child.tokens : [child])]))
      if (item.task) runs.unshift({ text: item.checked ? '[x] ' : '[ ] ' })
      blocks.push({ kind: 'item', runs, depth, ordered: token.ordered, number: (Number(token.start) || 1) + index })
      item.tokens.forEach(child => { if (child.type === 'list') list(child as Tokens.List, depth + 1) })
    })
  }
  const walk = (tokens: Token[], quoted = false) => {
    for (const token of tokens) {
      if (token.type === 'heading') blocks.push({ kind: 'heading', level: token.depth, runs: mergeRuns(inline(token.tokens)) })
      else if (token.type === 'paragraph' || token.type === 'text') {
        const runs = mergeRuns(inline(token.tokens ?? [token]))
        if (runsText(runs).trim()) blocks.push(quoted ? { kind: 'quote', runs } : { kind: 'para', runs })
      } else if (token.type === 'list') list(token as Tokens.List, 0)
      else if (token.type === 'code') blocks.push({ kind: 'code', text: token.text })
      else if (token.type === 'blockquote') walk(token.tokens ?? [], true)
      else if (token.type === 'hr') blocks.push({ kind: 'rule' })
      else if (token.type === 'table') {
        const table = token as Tokens.Table
        blocks.push({ kind: 'table', rows: [table.header.map(cell => inline(cell.tokens).map(run => ({ ...run, bold: true }))), ...table.rows.map(row => row.map(cell => inline(cell.tokens)))] })
      } else if (token.type === 'html' && typeof DOMParser !== 'undefined') blocks.push(...htmlToBlocks(token.text))
    }
  }
  walk(marked.lexer(source.replace(/^\ufeff/, '')))
  return blocks
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'SELECT', 'BUTTON'])
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DL', 'DT', 'DD', 'FORM', 'FIELDSET', 'DETAILS', 'SUMMARY', 'BODY', 'CENTER'])

export function htmlToBlocks(source: string): Block[] {
  const blocks: Block[] = []
  let line: Run[] = []
  let quoted = false
  const tidy = (runs: Run[]) => {
    const merged = mergeRuns(runs)
    merged.forEach((run, i) => { if (/[\s]$/.test(merged[i - 1]?.text ?? ' ')) run.text = run.text.replace(/^ +/, '') })
    if (merged.length) merged[merged.length - 1].text = merged[merged.length - 1].text.trimEnd()
    return merged.filter(run => run.text)
  }
  const flush = () => {
    const runs = tidy(line); line = []
    if (runs.length) blocks.push(quoted ? { kind: 'quote', runs } : { kind: 'para', runs })
  }
  const collect = (node: Node, style: Omit<Run, 'text'>, into: Run[]) => {
    if (node.nodeType === 3) { into.push({ ...style, text: (node.textContent ?? '').replace(/[ \t\r\n\f]+/g, ' ') }); return }
    if (node.nodeType !== 1 || SKIP.has((node as Element).tagName.toUpperCase())) return
    const element = node as Element, tag = element.tagName
    if (tag === 'BR') { into.push({ ...style, text: '\n' }); return }
    if (tag === 'IMG') { const alt = element.getAttribute('alt'); if (alt) into.push({ ...style, italic: true, text: `[Image: ${alt}]` }); return }
    const next = {
      ...style,
      ...(tag === 'B' || tag === 'STRONG' || tag === 'TH' ? { bold: true } : {}), ...(tag === 'I' || tag === 'EM' || tag === 'CITE' ? { italic: true } : {}),
      ...(tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' ? { code: true } : {}), ...(tag === 'S' || tag === 'DEL' || tag === 'STRIKE' ? { strike: true } : {}),
    }
    element.childNodes.forEach(child => collect(child, next, into))
  }
  const list = (element: Element, depth: number) => {
    let number = Number(element.getAttribute('start')) || 1
    for (const item of element.children) {
      if (item.tagName !== 'LI') { if (/^[UO]L$/.test(item.tagName)) list(item, depth + 1); continue }
      const runs: Run[] = []
      item.childNodes.forEach(child => { if (!/^[UO]L$/.test(child.nodeName)) collect(child, {}, runs) })
      blocks.push({ kind: 'item', runs: tidy(runs), depth, ordered: element.tagName === 'OL', number: number++ })
      item.querySelectorAll(':scope > ul, :scope > ol').forEach(nested => list(nested, depth + 1))
    }
  }
  const walk = (node: Node) => {
    if (node.nodeType !== 1) { collect(node, {}, line); return }
    const element = node as Element, tag = element.tagName.toUpperCase()
    if (SKIP.has(tag) || element.hasAttribute('hidden')) return
    if (/^H[1-6]$/.test(tag)) { flush(); const runs: Run[] = []; collect(element, {}, runs); const clean = tidy(runs); if (clean.length) blocks.push({ kind: 'heading', level: Number(tag[1]), runs: clean }) }
    else if (tag === 'UL' || tag === 'OL' || tag === 'MENU') { flush(); list(element, 0) }
    else if (tag === 'PRE') { flush(); blocks.push({ kind: 'code', text: (element.textContent ?? '').replace(/^\n|\n$/g, '') }) }
    else if (tag === 'HR') { flush(); blocks.push({ kind: 'rule' }) }
    else if (tag === 'BLOCKQUOTE') { flush(); quoted = true; element.childNodes.forEach(walk); flush(); quoted = false }
    else if (tag === 'TABLE') {
      flush()
      const rows = [...element.querySelectorAll('tr')].filter(row => row.closest('table') === element)
        .map(row => [...row.children].filter(cell => /^T[DH]$/.test(cell.tagName)).map(cell => { const runs: Run[] = []; collect(cell, {}, runs); return tidy(runs) }))
        .filter(row => row.length)
      if (rows.length) blocks.push({ kind: 'table', rows })
    } else if (BLOCK.has(tag)) { flush(); element.childNodes.forEach(walk); flush() }
    else if (element.querySelector('p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,pre,section,article')) element.childNodes.forEach(walk)
    else collect(element, {}, line)
  }
  new DOMParser().parseFromString(source, 'text/html').body.childNodes.forEach(walk)
  flush()
  return blocks
}

const PAGE = { width: 595.28, height: 841.89, margin: 54 }
const HEADINGS = [20, 16, 13.5, 12, 11, 11]
const INK = rgb(.06, .09, .16), SOFT = rgb(.36, .4, .47), LINE = rgb(.8, .83, .87)
type Piece = { text: string; style: TextStyle; strike?: boolean; width: number }

/** Lays the blocks out on A4 pages. `images` reports whether any text had to be drawn as a picture. */
export async function blocksToPdf(blocks: Block[], title: string): Promise<{ bytes: Uint8Array; pages: number; images: boolean }> {
  if (!blocks.some(block => block.kind === 'image' || 'text' in block && block.text.trim() || 'runs' in block && runsText(block.runs).trim() || block.kind === 'table')) throw new Error('There is no text to put in the PDF.')
  const doc = await PDFDocument.create()
  doc.setTitle(title); doc.setProducer('Paperclip')
  const painter = await TextPainter.create(doc)
  let page = doc.addPage([PAGE.width, PAGE.height])
  let y = PAGE.height - PAGE.margin
  const newPage = () => { page = doc.addPage([PAGE.width, PAGE.height]); y = PAGE.height - PAGE.margin }
  const room = (height: number) => { if (y - height < PAGE.margin && y < PAGE.height - PAGE.margin) newPage() }

  const wrap = (runs: Run[], size: number, width: number, base: Partial<TextStyle> = {}, keepSpaces = false): Piece[][] => {
    const lines: Piece[][] = [[]]
    let used = 0
    const push = (text: string, style: TextStyle, strike?: boolean) => {
      const wide = painter.width(text, style)
      const last = lines.at(-1)!.at(-1)
      if (last && last.strike === strike && last.style.bold === style.bold && last.style.italic === style.italic && last.style.mono === style.mono
        && painter.canEncode(last.text, last.style) === painter.canEncode(text, style)) { last.text += text; last.width += wide }
      else lines.at(-1)!.push({ text, style, strike, width: wide })
      used += wide
    }
    const feed = () => { lines.push([]); used = 0 }
    for (const run of runs) {
      const style: TextStyle = { size, bold: run.bold || base.bold, italic: run.italic || base.italic, mono: run.code || base.mono }
      run.text.split('\n').forEach((part, index) => {
        if (index) feed()
        for (const word of cleanText(part).match(/ +|[^ ]+/g) ?? []) {
          if (word[0] === ' ') { if (used || keepSpaces) push(word, style, run.strike); continue }
          if (used && used + painter.width(word, style) > width) feed()
          if (painter.width(word, style) <= width - used) { push(word, style, run.strike); continue }
          // Longer than a whole line (URLs, CJK): break between characters.
          for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)) {
            if (used && used + painter.width(segment, style) > width) feed()
            push(segment, style, run.strike)
          }
        }
      })
    }
    return lines
  }
  const drawLine = async (pieces: Piece[], x: number, baseline: number, color = INK) => {
    for (const piece of pieces) {
      await painter.draw(page, piece.text, { ...piece.style, x, y: baseline, color })
      if (piece.strike) page.drawLine({ start: { x, y: baseline + piece.style.size * .28 }, end: { x: x + piece.width, y: baseline + piece.style.size * .28 }, thickness: .7, color })
      x += piece.width
    }
  }
  const flow = async (lines: Piece[][], size: number, x: number, color = INK, before?: (top: number, height: number) => void) => {
    const height = size * 1.42
    for (const line of lines) {
      room(height)
      before?.(y, height)
      await drawLine(line, x, y - size, color)
      y -= height
    }
  }
  const full = PAGE.width - PAGE.margin * 2
  for (const [index, block] of blocks.entries()) {
    if (block.kind === 'break') { if (index && index < blocks.length - 1) newPage() }
    else if (block.kind === 'rule') { room(18); page.drawLine({ start: { x: PAGE.margin, y: y - 9 }, end: { x: PAGE.margin + full, y: y - 9 }, thickness: .8, color: LINE }); y -= 18 }
    else if (block.kind === 'heading') {
      const size = HEADINGS[Math.min(block.level, 6) - 1]
      if (y < PAGE.height - PAGE.margin) y -= size * .55
      const lines = wrap(block.runs, size, full, { bold: true })
      room(lines.length * size * 1.42 + 30) // keep with the next line
      await flow(lines, size, PAGE.margin); y -= 4
    } else if (block.kind === 'para') { await flow(wrap(block.runs, 11, full, {}, block.tight), 11, PAGE.margin); if (!block.tight) y -= 7 }
    else if (block.kind === 'quote') {
      await flow(wrap(block.runs, 11, full - 16, { italic: true }), 11, PAGE.margin + 16, SOFT,
        (top, height) => page.drawRectangle({ x: PAGE.margin + 2, y: top - height, width: 2.5, height, color: LINE })); y -= 7
    } else if (block.kind === 'item') {
      const indent = PAGE.margin + 8 + Math.min(block.depth, 6) * 16
      const marker = block.ordered ? `${block.number}.` : block.depth % 2 ? '–' : '•'
      const hang = Math.max(14, painter.width(marker, { size: 11 }) + 6)
      room(16)
      await painter.draw(page, marker, { x: indent, y: y - 11, size: 11 })
      await flow(wrap(block.runs, 11, full - (indent - PAGE.margin) - hang), 11, indent + hang)
      y -= blocks[index + 1]?.kind === 'item' ? 2 : 7
    } else if (block.kind === 'code') {
      y -= 2
      await flow(block.text.split('\n').flatMap(line => wrap([{ text: line, code: true }], 9.5, full - 16, {}, true)), 9.5, PAGE.margin + 8, INK,
        (top, height) => page.drawRectangle({ x: PAGE.margin, y: top - height - 1, width: full, height: height + 1, color: rgb(.955, .965, .98) })); y -= 9
    } else if (block.kind === 'image') {
      const image = block.type === 'png' ? await doc.embedPng(block.bytes) : await doc.embedJpg(block.bytes)
      const scale = Math.min(1, full / image.width, (PAGE.height - PAGE.margin * 2) / image.height)
      room(image.height * scale)
      page.drawImage(image, { x: PAGE.margin, y: y - image.height * scale, width: image.width * scale, height: image.height * scale })
      y -= image.height * scale + 9
    } else {
      await drawTable(block.rows.map(row => row.map(runs => runs)))
      y -= 9
    }
  }
  async function drawTable(rows: Run[][][]) {
    const columns = Math.max(...rows.map(row => row.length))
    const widths = columnWidths(rows, columns, full, (text, bold) => painter.width(cleanText(text), { size: 9.5, bold }))
    for (const row of rows) {
      const cells = Array.from({ length: columns }, (_, c) => wrap(row[c] ?? [], 9.5, widths[c] - 8))
      const total = Math.max(1, ...cells.map(lines => lines.length))
      for (let from = 0; from < total;) {
        room(20)
        const fit = Math.max(1, Math.min(total - from, Math.floor((y - PAGE.margin - 7) / 13)))
        const height = fit * 13 + 7
        let x = PAGE.margin
        for (let c = 0; c < columns; c++) {
          page.drawRectangle({ x, y: y - height, width: widths[c], height, borderColor: LINE, borderWidth: .7 })
          for (let i = 0; i < fit; i++) await drawLine(cells[c][from + i] ?? [], x + 4, y - 13 * (i + 1))
          x += widths[c]
        }
        y -= height; from += fit
      }
    }
  }
  return { bytes: await doc.save(), pages: doc.getPageCount(), images: painter.usedImages }
}

/** Shares `total` between columns by content, without letting one long cell starve the rest. */
export function columnWidths(rows: Run[][][], columns: number, total: number, measure: (text: string, bold?: boolean) => number): number[] {
  const wanted = Array.from({ length: columns }, (_, c) => Math.min(total * .6, Math.max(28, ...rows.slice(0, 200).map(row => measure(runsText(row[c] ?? []), row[c]?.[0]?.bold) + 12))))
  const sum = wanted.reduce((a, b) => a + b, 0)
  return wanted.map(width => width * total / sum)
}

export const escapeXml = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

export function blocksToDocx(blocks: Block[], title = ''): Uint8Array {
  const runXml = (run: Run) => {
    const props = `${run.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${run.bold ? '<w:b/>' : ''}${run.italic ? '<w:i/>' : ''}${run.strike ? '<w:strike/>' : ''}`
    return run.text.split('\n').map((part, i) => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}${i ? '<w:br/>' : ''}${part.split('\t').map(text => `<w:t xml:space="preserve">${escapeXml(text)}</w:t>`).join('<w:tab/>')}</w:r>`).join('')
  }
  const para = (runs: Run[], props = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${runs.map(runXml).join('')}</w:p>`
  const lists: number[] = [] // starting number of each ordered list
  let openList = 0
  const body = blocks.map((block, index) => {
    if (block.kind !== 'item') openList = 0
    switch (block.kind) {
      case 'heading': return para(block.runs, `<w:pStyle w:val="Heading${Math.min(block.level, 6)}"/>`)
      case 'para': return para(block.runs, block.tight ? '<w:spacing w:after="0"/>' : '')
      case 'quote': return para(block.runs, '<w:pStyle w:val="Quote"/>')
      case 'code': return para([{ text: block.text }], '<w:pStyle w:val="Code"/>')
      case 'break': return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
      case 'rule': return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="B4BCC8"/></w:pBdr></w:pPr></w:p>'
      case 'image': return ''
      case 'item': {
        if (block.ordered && (!openList || block.depth === 0 && block.number === 1)) { lists.push(block.depth === 0 ? block.number : 1); openList = lists.length + 1 }
        return para(block.runs, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${Math.min(block.depth, 8)}"/><w:numId w:val="${block.ordered ? openList : 1}"/></w:numPr>`)
      }
      case 'table': {
        const columns = Math.max(...block.rows.map(row => row.length))
        return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(columns)}</w:tblGrid>${block.rows.map(row => `<w:tr>${Array.from({ length: columns }, (_, c) => `<w:tc><w:tcPr/>${para(row[c] ?? [])}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>${blocks[index + 1]?.kind === 'table' || index === blocks.length - 1 ? '<w:p/>' : ''}`
      }
    }
  }).join('\n')
  const level = (i: number, format: string, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`
  const levels = (make: (i: number) => string) => Array.from({ length: 9 }, (_, i) => make(i)).join('')
  const style = (id: string, name: string, ppr: string, rpr: string) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[36, 30, 26, 24, 22, 22].map((size, i) => style(`Heading${i + 1}`, `heading ${i + 1}`, `<w:keepNext/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="${i}"/>`, `<w:b/><w:sz w:val="${size}"/>`)).join('')}${style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/>', '')}${style('Quote', 'Quote', '<w:ind w:left="480"/>', '<w:i/><w:color w:val="555F6E"/>')}${style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F4F8"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>')}<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B4BCC8"/>`).join('')}</w:tblBorders></w:tblPr></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(i => level(i, 'bullet', i % 2 ? '–' : '•'))}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(i => level(i, 'decimal', `%${i + 1}.`))}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`,
    'word/document.xml': `<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, new TextEncoder().encode(XML + xml)])))
}

/** Adds the document title unless the text already opens with it. */
export function withTitle(blocks: Block[], title: string): Block[] {
  const first = blocks.find(block => block.kind !== 'rule')
  if (!title.trim() || first?.kind === 'heading' && runsText(first.runs).trim().toLowerCase() === title.trim().toLowerCase()) return blocks
  return [{ kind: 'heading', level: 1, runs: [{ text: title.trim() }] }, ...blocks]
}
