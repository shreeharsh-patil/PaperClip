import { detectDelimiter, parseCsv, serializeCsv, type Delimiter } from '../data/data-core'

export type Settings = { delimiter: Delimiter | 'auto'; header: boolean }
export type RuleKind = 'trim' | 'case' | 'replace' | 'rename' | 'drop-empty' | 'dedupe' | 'split'
export type Rule = { kind: RuleKind; column: number; find: string; value: string }
export type ChartKind = 'bar' | 'line' | 'histogram' | 'scatter' | 'pie'
export type ChartOptions = { kind: ChartKind; x: number; y: number; bins: number }
const LIMIT = 2 * 1024 * 1024
const MAX_CELLS = 300_000
const MAX_EXPORT = LIMIT * 4

export function openCsv(text: string, settings: Settings) {
  if (new TextEncoder().encode(text).length > LIMIT) throw Error('Open a UTF-8 file no larger than 2 MiB.')
  const delimiter = settings.delimiter === 'auto' ? detectDelimiter(text) : settings.delimiter
  const all = parseCsv(text, delimiter)
  if (!all.length) throw Error('Enter CSV data or open a file first.')
  const header = settings.header ? all.shift()! : []
  const width = all.reduce((max, row) => Math.max(max, row.length), header.length)
  return { rows: all, header, width, delimiter,
    columns: Array.from({ length: width }, (_, i) => header[i] || 'Column ' + (i + 1)) }
}

type Table = ReturnType<typeof openCsv>
const compact = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s
export function previewCsv(table: Table) {
  return { columns: table.columns.map(x => compact(x, 90)), preview: table.rows.slice(0, 18).map(row => row.slice(0, 18).map(v => compact(v, 130))),
    rowCount: table.rows.length }
}

function ensureBudget(rows: string[][], header: string[]) {
  let cells = header.length, chars = header.reduce((n, s) => n + s.length, 0)
  for (const row of rows) {
    cells += row.length
    for (const value of row) chars += value.length
    if (cells > MAX_CELLS || chars > MAX_EXPORT) throw Error('These operations produce too much data. Use fewer columns, rows or shorter replacements.')
  }
}

export function cleanCsv(table: Table, rules: Rule[], protect: boolean) {
  let rows = table.rows.map(row => row.slice())
  const header = table.header.slice()
  let width = table.width
  if (rules.length > 16) throw Error('Use no more than 16 operations at once.')
  for (const rule of rules) {
    const { kind, column, find, value } = rule
    if (column < -1 || column >= table.width || !Number.isInteger(column)) throw Error('Select an existing source column.')
    if (kind === 'rename') {
      if (!header.length || column < 0 || !value.trim()) throw Error('Rename requires a source column, a header row and a new name.')
      while (header.length <= column) header.push('')
      header[column] = value.trim()
    } else if (kind === 'drop-empty') {
      rows = rows.filter(row => row.some(x => x.trim() !== ''))
    } else if (kind === 'dedupe') {
      const seen = new Set<string>()
      rows = rows.filter(row => { const key = JSON.stringify(row); if (seen.has(key)) return false; seen.add(key); return true })
    } else if (kind === 'split') {
      if (column < 0 || !find || width >= 512) throw Error('Select a column and enter a non-empty split separator. The result can contain at most 512 columns.')
      const priorWidth = width++
      let allocated = 0
      rows = rows.map(row => {
        const cell = row[column] ?? '', at = cell.indexOf(find)
        allocated += width
        if (allocated > MAX_CELLS) throw Error('Splitting would produce too many cells.')
        const next = Array.from({ length: priorWidth }, (_, i) => row[i] ?? '')
        next[column] = at < 0 ? cell : cell.slice(0, at)
        next.push(at < 0 ? '' : cell.slice(at + find.length))
        return next
      })
      if (header.length) { const label = header[column] || table.columns[column]; while (header.length < priorWidth) header.push(''); header.push(label + ' (right)') }
    } else {
      if (kind === 'replace' && (!find || value.length > 256 || find.length > 256)) throw Error('Literal replacement needs 1–256 search characters and at most 256 replacement characters.')
      let chars = 0
      rows = rows.map(row => row.map((cell, i) => {
        let next = cell
        if (column === i || column === -1) {
          if (kind === 'trim') next = cell.trim()
          if (kind === 'case') next = value === 'upper' ? cell.toUpperCase() : cell.toLowerCase()
          if (kind === 'replace') {
            const parts = cell.split(find)
            if (cell.length + (parts.length - 1) * (value.length - find.length) + chars > MAX_EXPORT) throw Error('Replacement would exceed the export size limit.')
            next = parts.join(value)
          }
        }
        chars += next.length
        if (chars > MAX_EXPORT) throw Error('The cleaned text exceeds the export size limit.')
        return next
      }))
    }
    ensureBudget(rows, header)
  }
  if (!rows.length && !header.length) throw Error('No rows remain after cleaning. Undo an operation to export data.')
  const csv = serializeCsv(header.length ? [header, ...rows] : rows, table.delimiter, protect)
  if (new TextEncoder().encode(csv).length > MAX_EXPORT) throw Error('The cleaned file exceeds the 8 MiB export limit.')
  return { ...previewCsv({ ...table, rows, columns: Array.from({ length: width }, (_, i) => header[i] || table.columns[i] || 'Column ' + (i + 1)) }),
    csv, delimiter: table.delimiter, removed: table.rows.length - rows.length }
}

export type Point = { label: string; x: number; y: number; end?: number }
const parseNumber = (cell: string | undefined) => {
  const str = cell?.trim() ?? ''
  const n = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(str) ? Number(str) : NaN
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : NaN
}
const shortNumber = (n: number) => String(Number(n.toPrecision(4)))
export function chartCsv(table: Table, { kind, x, y, bins }: ChartOptions) {
  if (y < 0 || y >= table.width || (kind !== 'histogram' && (x < 0 || x >= table.width))) throw Error('Select valid columns.')
  const points: Point[] = []
  const totals = new Map<string, number>()
  let skipped = 0, used = 0, zero = 0
  for (const row of table.rows) {
    const number = parseNumber(row[y]), horizontal = kind === 'scatter' ? parseNumber(row[x]) : 0
    if (!Number.isFinite(number) || !Number.isFinite(horizontal)) { skipped++; continue }
    if (kind === 'pie' && number < 0) throw Error('Pie charts require non-negative values. Choose a different value column or chart type.')
    if (kind === 'pie' && number === 0) { zero++; continue }
    used++
    const label = row[x]?.trim() || '(empty)'
    if (kind === 'pie') {
      totals.set(label, (totals.get(label) ?? 0) + number)
      if (totals.size > 12) throw Error('Pie charts support up to 12 distinct non-zero categories. Filter the CSV or choose another chart.')
    } else points.push({ label, x: horizontal, y: number })
    if ((kind === 'bar' || kind === 'line') && points.length > 100) throw Error('Bar and line charts support up to 100 valid rows. Filter the data or use a histogram.')
    if (kind === 'scatter' && points.length > 2000) throw Error('Scatter plots support up to 2,000 valid rows. Filter the data first.')
  }
  if (!used) throw Error('No plottable values. Choose numeric columns with non-empty data.')
  if (kind === 'pie') for (const [label, value] of totals) points.push({ label, x: 0, y: value })
  if (kind === 'histogram') {
    if (!Number.isInteger(bins) || bins < 2 || bins > 30) throw Error('Choose between 2 and 30 bins.')
    let low = Infinity, high = -Infinity
    for (const p of points) { low = Math.min(low, p.y); high = Math.max(high, p.y) }
    const step = (high - low) / bins
    if (!step) points.splice(0, points.length, { label: shortNumber(low), x: low, end: high, y: used })
    else {
      const counts = new Array<number>(bins).fill(0)
      for (const p of points) counts[Math.max(0, Math.min(bins - 1, Math.floor((p.y - low) / step)))]++
      points.splice(0, points.length, ...counts.map((count, i) => ({ label: shortNumber(low + i * step) + '–' + shortNumber(i === bins - 1 ? high : low + (i + 1) * step), x: low + i * step, end: i === bins - 1 ? high : low + (i + 1) * step, y: count })))
    }
  }
  const title = compact(table.columns[y], 50) + (kind === 'histogram' ? ' distribution' : ' by ' + compact(table.columns[x], 40))
  return { points, skipped, used, zero, title, svg: drawChart(kind, points, title) }
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[c]!)
const palette = ['#254cb9','#a93a17','#116b58','#694a99','#865c07','#287490','#9f366e','#4a596e','#526b14','#80502f','#236d8a','#6347ad']
function drawChart(kind: ChartKind, points: Point[], title: string) {
  const label = (x: number, y: number, text: string, align = 'start', size = 12) => `<text x="${x}" y="${y}" text-anchor="${align}" font-size="${size}">${xml(text)}</text>`
  const line = (ax: number, ay: number, bx: number, by: number, color: string) => `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${color}"/>`
  let body = label(24, 30, title, 'start', 16)
  if (kind === 'pie') {
    const total = points.reduce((sum, p) => sum + p.y, 0)
    let angle = -Math.PI / 2
    points.forEach((p, i) => {
      const sweep = p.y / total * Math.PI * 2
      const end = angle + sweep
      const xy = (a: number) => `${204 + 120 * Math.cos(a)},${205 + 120 * Math.sin(a)}`
      body += sweep >= Math.PI * 2 - 1e-12 ? `<circle cx="204" cy="205" r="120" fill="${palette[i]}"/>`
        : `<path d="M204,205 L${xy(angle)} A120,120 0 ${sweep > Math.PI ? 1 : 0},1 ${xy(end)} Z" fill="${palette[i]}" stroke="#fff"/>`
      angle = end
      const y = 68 + i * 25
      body += `<rect x="380" y="${y - 10}" width="11" height="11" fill="${palette[i]}"/>` + label(399, y, compact(p.label, 30) + ' · ' + shortNumber(100 * p.y / total) + '%')
    })
  } else {
    const left = 74, right = 686, top = 65, bottom = 320
    const values = points.map(p => p.y)
    let min = Math.min(...values), max = Math.max(...values)
    if (kind === 'bar' || kind === 'histogram') { min = Math.min(min, 0); max = Math.max(max, 0) }
    if (min === max) { const pad = (Math.abs(min) || 1) * 0.1; min -= pad; max += pad }
    const yAt = (v: number) => bottom - (v - min) / (max - min) * (bottom - top)
    const xs = points.map(p => p.x), xMin = Math.min(...xs), xMax = Math.max(...xs)
    const step = (right - left) / points.length
    const xAt = (p: Point, i: number) => kind === 'scatter'
      ? xMax === xMin ? (right + left) / 2 : left + 6 + (p.x - xMin) / (xMax - xMin) * (right - left - 12)
      : left + (i + .5) * step
    for (let i = 0; i <= 4; i++) {
      const tick = min + (max - min) * i / 4, y = yAt(tick)
      body += line(left,y,right,y,'#c9cdd4') + label(left - 8, y + 4, shortNumber(tick), 'end')
    }
    if (kind === 'line') body += `<polyline points="${points.map((p, i) => `${xAt(p,i)},${yAt(p.y)}`).join(' ')}" fill="none" stroke="#254cb9" stroke-width="2"/>`
    points.forEach((p,i) => {
      const x = xAt(p,i), y = yAt(p.y)
      if (kind === 'bar' || kind === 'histogram') {
        const zero = yAt(0), w = step * .8
        body += `<rect x="${x - w/2}" y="${Math.min(zero,y)}" width="${w}" height="${Math.abs(zero-y)}" fill="#254cb9"><title>${xml(p.label)}: ${p.y}</title></rect>`
      } else body += `<circle cx="${x}" cy="${y}" r="${kind === 'scatter' ? 3 : 4}" fill="#254cb9"><title>${xml(kind === 'scatter' ? String(p.x) : p.label)}: ${p.y}</title></circle>`
      if (kind !== 'scatter' && i % Math.ceil(points.length / 6) === 0) body += label(x,354,compact(p.label,11),'middle',10)
    })
    if (kind === 'scatter') {
      if (xMin === xMax) body += label((right + left) / 2,354,shortNumber(xMin),'middle')
      else for (let i = 0; i <= 4; i++) body += label(left + 6 + i * (right - left - 12) / 4,354,shortNumber(xMin + i * (xMax - xMin) / 4),'middle')
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="390" viewBox="0 0 720 390" role="img"><title>${xml(title)}</title><rect width="720" height="390" fill="#fff"/><g fill="#202633" font-family="system-ui,sans-serif">${body}</g></svg>`
}
