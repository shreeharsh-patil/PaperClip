/**
 * Pure spreadsheet formula evaluator, converters, and templates for OfficeSuite.
 */
import type { Block, Run } from '../pdf-suite/rich-doc'
import type { SlideLayout } from '../pdf-suite/pptx-write'

export function colLabelToIndex(label: string): number {
  let idx = 0
  for (const ch of label.toUpperCase()) {
    idx = idx * 26 + (ch.charCodeAt(0) - 64)
  }
  return idx - 1
}

export function indexToColLabel(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.trim().match(/^([A-Za-z]{1,3})(\d{1,4})$/)
  if (!m) return null
  const col = colLabelToIndex(m[1]!)
  const row = Number(m[2]!) - 1
  if (row < 0 || col < 0) return null
  return { row, col }
}

class FormulaError extends Error {}
type Value = number | string // a plain cell keeps its text
type Ref = { row: number; col: number }

const clean = (value: number) => {
  if (!Number.isFinite(value)) throw new FormulaError('#NUM!')
  return Number(value.toPrecision(15)) // hides binary noise such as 0.1 + 0.2
}
/** Reads `raw` as a number the way a sheet does: blank text is not a number. */
const asNumber = (raw: string) => raw.trim() && Number.isFinite(Number(raw)) ? Number(raw) : undefined

function evaluate(grid: string[][], row: number, col: number, active: Set<string>, memo: Map<string, Value | FormulaError>): Value {
  const id = `${row}:${col}`
  const known = memo.get(id)
  if (known instanceof FormulaError) throw known
  if (known !== undefined) return known
  const raw = grid[row]?.[col] ?? ''
  if (!raw.startsWith('=')) return asNumber(raw) ?? raw
  if (active.has(id)) throw new FormulaError('#CYCLE')
  active.add(id)
  try {
    const value = parseFormula(raw.slice(1), ref => evaluate(grid, ref.row, ref.col, active, memo))
    memo.set(id, value)
    return value
  } catch (cause) {
    const error = cause instanceof FormulaError ? cause : new FormulaError('#ERR')
    memo.set(id, error)
    throw error
  } finally { active.delete(id) }
}

function parseFormula(source: string, read: (ref: Ref) => Value): Value {
  const tokens = source.match(/\s*(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|"[^"]*"|\$?[A-Za-z]{1,3}\$?\d+(?![A-Za-z\d(])|[A-Za-z]+|<=|>=|<>|[-+*/^%(),:<>=])/gi)?.map(token => token.trim()) ?? []
  if (tokens.join('') !== source.replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '') || !tokens.length) throw new FormulaError('#ERR')
  let at = 0
  const fail = (): never => { throw new FormulaError('#ERR') }
  const take = (token: string) => tokens[at] === token ? (at++, true) : false
  const need = (token: string) => { if (!take(token)) fail() }
  const cell = (token: string | undefined) => token ? parseCellRef(token.replace(/\$/g, '')) : null
  const number = (value: Value) => typeof value === 'number' ? value : value === '' ? 0 : asNumber(value) ?? (() => { throw new FormulaError('#VALUE!') })()
  const truthy = (value: Value) => typeof value === 'number' ? value !== 0 : value !== '' && value.toUpperCase() !== 'FALSE'

  const argument = (): Value[] => {
    const from = cell(tokens[at])
    if (from && tokens[at + 1] === ':') {
      const to = cell(tokens[at + 2]) ?? fail()
      at += 3
      const rows = [Math.min(from.row, to.row), Math.max(from.row, to.row)], cols = [Math.min(from.col, to.col), Math.max(from.col, to.col)]
      if ((rows[1] - rows[0] + 1) * (cols[1] - cols[0] + 1) > 50_000) throw new FormulaError('#REF!')
      const values: Value[] = []
      for (let r = rows[0]; r <= rows[1]; r++) for (let c = cols[0]; c <= cols[1]; c++) values.push(read({ row: r, col: c }))
      return values
    }
    // A lone reference may be blank or text, which the functions skip.
    if (from && (tokens[at + 1] === ',' || tokens[at + 1] === ')')) { at++; return [read(from)] }
    return [compare()]
  }
  const skipBranch = () => {
    let depth = 0
    while (at < tokens.length) {
      const tok = tokens[at]
      if (tok === '(') depth++
      else if (tok === ')') { if (!depth) return; depth-- }
      else if (tok === ',' && !depth) return
      at++
    }
  }
  const call = (name: string): Value => {
    const upper = name.toUpperCase()
    need('(')
    if (upper === 'IF') {
      const cond = truthy(compare())
      need(',')
      const whenTrue = cond ? compare() : (skipBranch(), 0)
      let whenFalse: Value = 'FALSE'
      if (take(',')) whenFalse = cond ? (skipBranch(), 0) : compare()
      need(')')
      return cond ? whenTrue : whenFalse
    }
    const values = argument()
    while (take(',')) values.push(...argument())
    need(')')
    const nums = values.filter((value): value is number => typeof value === 'number')
    const total = nums.reduce((a, b) => a + b, 0)
    switch (upper) {
      case 'SUM': return clean(total)
      case 'COUNT': return nums.length
      case 'COUNTA': return values.filter(v => v !== '').length
      case 'AVG': case 'AVERAGE': if (!nums.length) throw new FormulaError('#DIV/0'); return clean(total / nums.length)
      case 'MEDIAN': {
        if (!nums.length) throw new FormulaError('#NUM!')
        const sorted = [...nums].sort((a, b) => a - b)
        const mid = Math.floor(sorted.length / 2)
        return sorted.length % 2 ? sorted[mid]! : clean((sorted[mid - 1]! + sorted[mid]!) / 2)
      }
      case 'PRODUCT': return nums.length ? clean(nums.reduce((a, b) => a * b, 1)) : 0
      case 'MIN': return nums.reduce((a, b) => Math.min(a, b), nums[0] ?? 0)
      case 'MAX': return nums.reduce((a, b) => Math.max(a, b), nums[0] ?? 0)
      case 'ABS': return Math.abs(nums[0] ?? fail())
      case 'SQRT': { const v = nums[0] ?? fail(); if (v < 0) throw new FormulaError('#NUM!'); return clean(Math.sqrt(v)) }
      case 'FLOOR': { const v = nums[0] ?? fail(), sig = nums[1] ?? 1; if (!sig) throw new FormulaError('#DIV/0'); return clean(Math.floor(v / sig) * sig) }
      case 'CEIL': case 'CEILING': { const v = nums[0] ?? fail(), sig = nums[1] ?? 1; if (!sig) throw new FormulaError('#DIV/0'); return clean(Math.ceil(v / sig) * sig) }
      case 'CONCAT': return values.map(v => String(v)).join('')
      case 'ROUND': { const value = nums[0] ?? fail(), scale = 10 ** Math.max(-12, Math.min(12, Math.trunc(nums[1] ?? 0))); return clean(Math.sign(value) * Math.round(Number((Math.abs(value) * scale).toPrecision(15))) / scale) }
      default: throw new FormulaError('#NAME?')
    }
  }
  const primary = (): Value => {
    const token = tokens[at++] ?? fail()
    if (token === '(') { const value = compare(); need(')'); return value }
    if (/^[\d.]/.test(token)) return Number(token)
    if (token[0] === '"') return token.slice(1, -1)
    const ref = cell(token)
    if (ref) return read(ref)
    return /^[A-Za-z]+$/.test(token) ? call(token) : fail()
  }
  const percent = (): Value => { let value = primary(); while (take('%')) value = clean(number(value) / 100); return value }
  const unary = (): Value => take('-') ? -number(unary()) : take('+') ? unary() : percent()
  const power = (): Value => { let value = unary(); while (take('^')) value = clean(number(value) ** number(unary())); return value }
  const product = (): Value => {
    let value = power()
    for (;;) {
      if (take('*')) value = clean(number(value) * number(power()))
      else if (take('/')) { const by = number(power()); if (!by) throw new FormulaError('#DIV/0'); value = clean(number(value) / by) }
      else return value
    }
  }
  const sum = (): Value => {
    let value = product()
    for (;;) {
      if (take('+')) value = clean(number(value) + number(product()))
      else if (take('-')) value = clean(number(value) - number(product()))
      else return value
    }
  }
  const cmp = (a: Value, b: Value) => typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { sensitivity: 'base' })
  const compare = (): Value => {
    const left = sum()
    if (take('=')) return cmp(left, sum()) === 0 ? 'TRUE' : 'FALSE'
    if (take('<>')) return cmp(left, sum()) !== 0 ? 'TRUE' : 'FALSE'
    if (take('<=')) return cmp(left, sum()) <= 0 ? 'TRUE' : 'FALSE'
    if (take('>=')) return cmp(left, sum()) >= 0 ? 'TRUE' : 'FALSE'
    if (take('<')) return cmp(left, sum()) < 0 ? 'TRUE' : 'FALSE'
    if (take('>')) return cmp(left, sum()) > 0 ? 'TRUE' : 'FALSE'
    return left
  }
  const value = compare()
  if (at < tokens.length) fail()
  return value === '' ? 0 : value
}

export type FormulaMemo = Map<string, Value | FormulaError>
export const createFormulaMemo = (): FormulaMemo => new Map()

/** What a cell shows. Pass one `memo` when reading many cells of the same grid. */
export function resolveCell(grid: string[][], row: number, col: number, memo: FormulaMemo = new Map()): string {
  const raw = grid[row]?.[col] ?? ''
  if (!raw.startsWith('=')) return raw
  try { return String(evaluate(grid, row, col, new Set(), memo)) }
  catch (cause) { return cause instanceof FormulaError ? cause.message : cause instanceof RangeError ? '#REF!' : '#ERR' }
}

/** Converts rendered HTML into clean plain text with HTML entities decoded. */
export function htmlToPlainText(html: string): string {
  const spaced = html
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|pre)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t')
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(spaced, 'text/html')
    return (doc.body.textContent ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  return spaced
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function gridToCsv(grid: string[][], evaluated = false): string {
  const memo: FormulaMemo = new Map()
  return grid
    .map((row, r) =>
      row
        .map((_, c) => {
          const val = evaluated ? resolveCell(grid, r, c, memo) : (grid[r]?.[c] ?? '')
          return /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val
        })
        .join(',')
    )
    .join('\n')
}

export function gridToMarkdownTable(grid: string[][], evaluated = true): string {
  const width = Math.max(0, ...grid.map(row => row.length))
  if (!grid.length || !width) return ''
  const memo: FormulaMemo = new Map()
  const cell = (r: number, c: number) => {
    const val = evaluated ? resolveCell(grid, r, c, memo) : (grid[r]?.[c] ?? '')
    return val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  }
  const header = `| ${Array.from({ length: width }, (_, c) => cell(0, c)).join(' | ')} |`
  const divider = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`
  const body = grid.slice(1).map((_, i) => `| ${Array.from({ length: width }, (_, c) => cell(i + 1, c)).join(' | ')} |`)
  return [header, divider, ...body].join('\n')
}

export function gridToJson(grid: string[][], evaluated = true): string {
  const width = Math.max(0, ...grid.map(row => row.length))
  if (grid.length < 2 || !width) return JSON.stringify([], null, 2)
  const memo: FormulaMemo = new Map()
  const seen = new Map<string, number>()
  const headers = Array.from({ length: width }, (_, c) => {
    const raw = (evaluated ? resolveCell(grid, 0, c, memo) : (grid[0]?.[c] ?? '')).trim() || indexToColLabel(c)
    const count = (seen.get(raw) ?? 0) + 1
    seen.set(raw, count)
    return count > 1 ? `${raw}_${count}` : raw
  })
  const objects = grid.slice(1).map((_, i) => {
    const obj: Record<string, string | number> = {}
    headers.forEach((key, c) => {
      const val = evaluated ? resolveCell(grid, i + 1, c, memo) : (grid[i + 1]?.[c] ?? '')
      const num = asNumber(val)
      obj[key] = num !== undefined ? num : val
    })
    return obj
  })
  return JSON.stringify(objects, null, 2)
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

function runsToHtml(runs: Run[]): string {
  return runs.map(run => {
    let text = escapeHtml(run.text).replace(/\n/g, '<br>')
    if (run.code) text = `<code>${text}</code>`
    if (run.strike) text = `<s>${text}</s>`
    if (run.italic) text = `<em>${text}</em>`
    if (run.bold) text = `<strong>${text}</strong>`
    return text
  }).join('')
}

/** Converts parsed DOCX/Markdown blocks into safe HTML for visual editing. */
export function blocksToHtml(blocks: Block[]): string {
  const out: string[] = []
  let openList: 'ul' | 'ol' | null = null
  const closeList = () => {
    if (openList) { out.push(`</${openList}>`); openList = null }
  }
  for (const block of blocks) {
    if (block.kind !== 'item') closeList()
    switch (block.kind) {
      case 'heading': {
        const level = Math.min(6, Math.max(1, block.level))
        out.push(`<h${level}>${runsToHtml(block.runs)}</h${level}>`)
        break
      }
      case 'para':
        out.push(`<p>${runsToHtml(block.runs)}</p>`)
        break
      case 'quote':
        out.push(`<blockquote><p>${runsToHtml(block.runs)}</p></blockquote>`)
        break
      case 'code':
        out.push(`<pre><code>${escapeHtml(block.text)}</code></pre>`)
        break
      case 'rule':
      case 'break':
        out.push('<hr>')
        break
      case 'item': {
        const tag = block.ordered ? 'ol' : 'ul'
        if (openList !== tag) { closeList(); out.push(`<${tag}>`); openList = tag }
        out.push(`<li>${runsToHtml(block.runs)}</li>`)
        break
      }
      case 'table': {
        const rows = block.rows.map((row, r) => {
          const cellTag = r === 0 ? 'th' : 'td'
          return `<tr>${row.map(cell => `<${cellTag}>${runsToHtml(cell)}</${cellTag}>`).join('')}</tr>`
        }).join('')
        out.push(`<table>${rows}</table>`)
        break
      }
      case 'image':
        break
    }
  }
  closeList()
  return out.join('\n')
}

function runsToMarkdown(runs: Run[]): string {
  return runs.map(run => {
    let text = run.text
    if (!text) return ''
    if (run.code) text = `\`${text}\``
    if (run.strike) text = `~~${text}~~`
    if (run.italic) text = `*${text}*`
    if (run.bold) text = `**${text}**`
    return text
  }).join('')
}

/** Converts parsed DOCX/HTML blocks into readable Markdown. */
export function blocksToMarkdown(blocks: Block[]): string {
  return blocks.map(block => {
    switch (block.kind) {
      case 'heading': return `${'#'.repeat(Math.min(6, Math.max(1, block.level)))} ${runsToMarkdown(block.runs)}`
      case 'para': return runsToMarkdown(block.runs)
      case 'quote': return runsToMarkdown(block.runs).split('\n').map(line => `> ${line}`).join('\n')
      case 'code': return `\`\`\`\n${block.text}\n\`\`\``
      case 'rule':
      case 'break': return '---'
      case 'item': {
        const indent = '  '.repeat(Math.min(block.depth, 6))
        const marker = block.ordered ? `${block.number}.` : '-'
        return `${indent}${marker} ${runsToMarkdown(block.runs)}`
      }
      case 'table': {
        const cols = Math.max(0, ...block.rows.map(row => row.length))
        if (!cols) return ''
        const line = (row: Run[][]) => `| ${Array.from({ length: cols }, (_, c) => runsToMarkdown(row[c] ?? []).replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`
        return [line(block.rows[0] ?? []), `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`, ...block.rows.slice(1).map(line)].join('\n')
      }
      case 'image': return ''
    }
  }).filter(Boolean).join('\n\n')
}

export type SpreadsheetTemplate = {
  id: string
  name: string
  description: string
  sheets: { name: string; rows: string[][] }[]
}

export const SPREADSHEET_TEMPLATES: ReadonlyArray<SpreadsheetTemplate> = [
  {
    id: 'invoice-tracker',
    name: 'Invoice Line Items',
    description: 'Quantities, rates, line totals, and tax rollup across two sheets.',
    sheets: [
      {
        name: 'Line Items',
        rows: [
          ['Item', 'Quantity', 'Unit Price', 'Line Total'],
          ['UI Design Sprint', '2', '650', '=B2*C2'],
          ['Frontend Implementation', '5', '420', '=B3*C3'],
          ['QA & Accessibility Pass', '1', '380', '=B4*C4'],
          ['Subtotal', '=SUM(B2:B4)', '', '=SUM(D2:D4)'],
          ['Tax (10%)', '', '', '=ROUND(D5*10%, 2)'],
          ['Grand Total', '', '', '=D5+D6'],
        ],
      },
      {
        name: 'Notes',
        rows: [
          ['Field', 'Value'],
          ['Invoice #', 'INV-2026-014'],
          ['Payment Terms', 'Net 14 days'],
          ['Currency', 'USD'],
        ],
      },
    ],
  },
  {
    id: 'monthly-budget',
    name: 'Monthly Budget',
    description: 'Compare planned vs. actual spending with variance formulas.',
    sheets: [
      {
        name: 'Budget',
        rows: [
          ['Category', 'Planned', 'Actual', 'Variance'],
          ['Rent & Utilities', '1450', '1480', '=B2-C2'],
          ['Groceries', '520', '468', '=B3-C3'],
          ['Transport', '180', '155', '=B4-C4'],
          ['Software & Tools', '95', '95', '=B5-C5'],
          ['Savings', '800', '800', '=B6-C6'],
          ['Total', '=SUM(B2:B6)', '=SUM(C2:C6)', '=SUM(D2:D6)'],
        ],
      },
      {
        name: 'Income',
        rows: [
          ['Source', 'Expected', 'Received'],
          ['Salary', '4200', '4200'],
          ['Freelance', '650', '500'],
          ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)'],
        ],
      },
    ],
  },
  {
    id: 'expense-log',
    name: 'Expense Log',
    description: 'Track receipts, categories, and reimbursable totals.',
    sheets: [
      {
        name: 'Expenses',
        rows: [
          ['Date', 'Vendor', 'Category', 'Amount'],
          ['2026-12-01', 'Metro Rail', 'Travel', '42.50'],
          ['2026-12-03', 'Corner Cafe', 'Meals', '18.75'],
          ['2026-12-06', 'Cloud Host', 'Infrastructure', '129.00'],
          ['2026-12-09', 'Bookstore', 'Learning', '54.20'],
          ['Total', '', '', '=SUM(D2:D5)'],
          ['Average', '', '', '=ROUND(AVG(D2:D5), 2)'],
          ['Max Expense', '', '', '=MAX(D2:D5)'],
        ],
      },
    ],
  },
  {
    id: 'attendance',
    name: 'Attendance Tracker',
    description: 'Monitor team or class attendance rates with automatic counts.',
    sheets: [
      {
        name: 'Attendance',
        rows: [
          ['Name', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Present'],
          ['Aarav Sharma', '1', '1', '1', '1', '1', '=SUM(B2:F2)'],
          ['Maya Nair', '1', '1', '0', '1', '1', '=SUM(B3:F3)'],
          ['Jordan Patel', '1', '0', '1', '1', '1', '=SUM(B4:F4)'],
          ['Daily Total', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(E2:E4)', '=SUM(F2:F4)', '=SUM(G2:G4)'],
        ],
      },
    ],
  },
  {
    id: 'gradebook',
    name: 'Gradebook',
    description: 'Weighted scores, averages, minimums, and maximums.',
    sheets: [
      {
        name: 'Grades',
        rows: [
          ['Student', 'Quiz (25%)', 'Project (35%)', 'Final (40%)', 'Weighted'],
          ['Student A', '88', '92', '90', '=ROUND(B2*25%+C2*35%+D2*40%, 1)'],
          ['Student B', '76', '85', '81', '=ROUND(B3*25%+C3*35%+D3*40%, 1)'],
          ['Student C', '95', '94', '97', '=ROUND(B4*25%+C4*35%+D4*40%, 1)'],
          ['Class Avg', '=ROUND(AVG(B2:B4), 1)', '=ROUND(AVG(C2:C4), 1)', '=ROUND(AVG(D2:D4), 1)', '=ROUND(AVG(E2:E4), 1)'],
        ],
      },
    ],
  },
  {
    id: 'blank',
    name: 'Blank Sheet',
    description: 'Empty 6 × 4 grid ready for your data.',
    sheets: [
      {
        name: 'Sheet 1',
        rows: [
          ['Column A', 'Column B', 'Column C', 'Column D'],
          ['', '', '', ''],
          ['', '', '', ''],
          ['', '', '', ''],
          ['', '', '', ''],
          ['', '', '', ''],
        ],
      },
    ],
  },
]

export type DeckSlideDraft = {
  title: string
  subtitle: string
  body: string
  bodyRight: string
  layout: SlideLayout
  notes: string
}

export type PresentationTemplate = {
  id: string
  name: string
  themeId: string
  slides: DeckSlideDraft[]
}

export const PRESENTATION_TEMPLATES: ReadonlyArray<PresentationTemplate> = [
  {
    id: 'quarterly-review',
    name: 'Quarterly Review',
    themeId: 'cobalt',
    slides: [
      { title: 'Q4 Product Review', subtitle: 'Highlights, metrics, and roadmap for next quarter', body: '', bodyRight: '', layout: 'cover', notes: 'Welcome everyone to the review.' },
      { title: 'Key Milestones', subtitle: '', body: 'Shipped local-first PDF & Office creation\nCut export latency by 42%\nExpanded document template library', bodyRight: '', layout: 'bullets', notes: 'Highlight client-side speed and privacy.' },
      { title: 'Wins vs. Next Focus', subtitle: '', body: 'Fast browser-local exports\nWCAG keyboard navigation\nZero server file uploads', bodyRight: 'Richer spreadsheet charts\nCollaborative share links\nOffline template packs', layout: 'two-column', notes: 'Contrast completed wins with next quarter priorities.' },
      { title: '“Simple tools that stay out of your way save hours every single week.”', subtitle: '', body: '— Product Design Team', bodyRight: '', layout: 'quote', notes: 'Close with customer takeaway.' },
    ],
  },
  {
    id: 'pitch-deck',
    name: 'Startup Pitch Deck',
    themeId: 'midnight',
    slides: [
      { title: 'Company Name', subtitle: 'One-sentence value proposition for your audience', body: '', bodyRight: '', layout: 'cover', notes: 'Introduce the team and mission.' },
      { title: 'The Problem', subtitle: '', body: 'Users juggle bloated desktop apps for basic files\nCloud converters require uploading private docs\nSimple tasks take too many clicks', bodyRight: '', layout: 'bullets', notes: 'Share one concrete customer story.' },
      { title: 'Our Solution', subtitle: '', body: 'Instant browser editors\nPrivate on-device processing\nReal DOCX, XLSX, PPTX, PDF outputs', bodyRight: '10× faster workflow\nZero login friction\nCross-platform desktop & mobile', layout: 'two-column', notes: 'Walk through the core demo briefly.' },
      { title: 'What We Are Asking For', subtitle: '', body: 'Pilot rollout with 5 partner teams\nFeedback on enterprise templates\nIntroductions to operations leads', bodyRight: '', layout: 'bullets', notes: 'Open the floor for Q&A.' },
    ],
  },
  {
    id: 'lesson-plan',
    name: 'Workshop / Lesson Deck',
    themeId: 'emerald',
    slides: [
      { title: 'Workshop Title', subtitle: '90-minute hands-on session · Facilitator Name', body: '', bodyRight: '', layout: 'cover', notes: 'Check audio and share worksheet link.' },
      { title: 'Learning Objectives', subtitle: '', body: 'Understand the core workflow end-to-end\nPractice with two guided examples\nLeave with a reusable template', bodyRight: '', layout: 'bullets', notes: 'Set expectations before diving in.' },
      { title: 'Guided Exercise', subtitle: '', body: 'Open the starter workbook\nReplace sample values with yours\nExport PDF & share summary', bodyRight: 'Timebox: 20 minutes\nPair up for peer review\nAsk questions in chat anytime', layout: 'two-column', notes: 'Start timer and walk around.' },
    ],
  },
  {
    id: 'blank',
    name: 'Blank Deck',
    themeId: 'slate',
    slides: [
      { title: 'Presentation Title', subtitle: 'Subtitle or presenter name', body: '', bodyRight: '', layout: 'cover', notes: '' },
      { title: 'Slide 2', subtitle: '', body: 'First key point\nSecond key point', bodyRight: '', layout: 'bullets', notes: '' },
    ],
  },
]

export const LETTER_TEMPLATES = {
  cover: {
    label: 'Job Cover Letter',
    subject: 'Application for Senior Product Engineer',
    body: 'Dear Hiring Manager,\n\nI am writing to express my interest in the Senior Product Engineer role. Over the past five years, I have built reliable web applications focused on performance, accessibility, and clear user workflows.\n\nThank you for your time and consideration. I welcome the opportunity to discuss how my background aligns with your team.\n\nSincerely,',
  },
  resignation: {
    label: 'Resignation Letter',
    subject: 'Notice of Resignation',
    body: 'Dear Manager,\n\nPlease accept this letter as formal notice that I am resigning from my position, with my final working day on [Last Working Day].\n\nThank you for the support and opportunities during my time with the team. I will ensure a smooth handover of all current responsibilities.\n\nSincerely,',
  },
  recommendation: {
    label: 'Recommendation Letter',
    subject: 'Letter of Recommendation',
    body: 'To Whom It May Concern,\n\nI am pleased to recommend [Candidate Name] based on our close collaboration over the past two years. They consistently delivered high-quality engineering work, communicated clearly across teams, and resolved complex problems methodically.\n\nI recommend them without hesitation.\n\nSincerely,',
  },
  notice: {
    label: 'Formal Notice',
    subject: 'Formal Account / Service Notice',
    body: 'Dear Recipient,\n\nThis letter serves as formal written confirmation regarding the matter referenced above. Please retain a copy for your records and reply with any questions within seven business days.\n\nRegards,',
  },
  internship: {
    label: 'Internship Application',
    subject: 'Application for Summer Engineering Internship',
    body: 'Dear Hiring Team,\n\nI am currently studying [Degree / Major] at [University Name] and would love to apply for the Summer Engineering Internship. I enjoy shipping practical software, writing clean tests, and learning from experienced mentors.\n\nI have attached my resume and project portfolio and would appreciate the chance to speak with you.\n\nBest regards,',
  },
  thankyou: {
    label: 'Interview Thank-You',
    subject: 'Thank you for speaking with me today',
    body: 'Dear [Interviewer Name],\n\nThank you for taking the time to discuss the [Role Name] position today. I enjoyed learning more about your team’s roadmap and how you approach [specific topic discussed].\n\nPlease let me know if there is any additional information I can share. I look forward to hearing from you.\n\nWarm regards,',
  },
  leave: {
    label: 'Leave Request',
    subject: 'Leave Request: [Start Date] to [End Date]',
    body: 'Dear [Manager Name],\n\nI am writing to request planned leave from [Start Date] through [End Date], returning to work on [Return Date].\n\nBefore leaving, I will complete [key deliverable] and hand over ongoing items to [Colleague Name]. Please let me know if these dates work for the team.\n\nThank you,',
  },
  reference: {
    label: 'Employment Reference',
    subject: 'Verification & Reference for [Candidate Name]',
    body: 'To Whom It May Concern,\n\nI confirm that [Candidate Name] worked with our organization as [Role Title] from [Start Date] to [End Date]. During this period, they demonstrated reliability, ownership, and strong collaboration skills.\n\nPlease feel free to contact me if you need further verification.\n\nSincerely,',
  },
} as const

export const DOCUMENT_TEMPLATES = [
  {
    id: 'project-brief',
    name: 'Project Brief',
    category: 'Project',
    summary: 'Objective, scope, milestones, and owners on one page.',
    content: '# Project Brief\n\n## Objective\nState the problem, target users, and measurable outcome.\n\n## Scope\n- Deliverable 1\n- Deliverable 2\n- Out of scope items\n\n## Timeline & Owners\n- Week 1: Discovery and architecture\n- Week 2: Implementation and QA',
  },
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    category: 'Operations',
    summary: 'Attendees, agenda, decisions, and action checklist.',
    content: '# Weekly Sync Notes\n\n## Attendees\n- Name 1\n- Name 2\n\n## Decisions\n- Approved Q3 scope and release checklist\n\n## Action Items\n- [ ] Owner: Confirm launch checklist by Friday',
  },
  {
    id: 'sop',
    name: 'Standard Operating Procedure',
    category: 'Operations',
    summary: 'Repeatable step-by-step playbook with prerequisites.',
    content: '# Standard Operating Procedure\n\n## Purpose\nDefine repeatable steps for release verification.\n\n## Prerequisites\n- Node.js 22+ installed\n- Clean test pass\n\n## Procedure\n1. Run unit and E2E suites.\n2. Verify staging deployment headers.\n3. Sign off release notes.',
  },
  {
    id: 'proposal',
    name: 'Client Proposal',
    category: 'Business',
    summary: 'Executive summary, deliverables, schedule, and fees.',
    content: '# Service Proposal\n\n## Executive Summary\nOutline the client goal and proposed engagement model.\n\n## Deliverables\n- Architecture review\n- Implementation sprints\n- Documentation & handoff\n\n## Investment & Schedule\nDetail milestones and payment terms.',
  },
  {
    id: 'prd',
    name: 'Product Requirements (PRD)',
    category: 'Product',
    summary: 'Goals, user stories, functional requirements, and metrics.',
    content: '# Product Requirements Document\n\n## Problem Statement\nDescribe the user pain point and supporting evidence.\n\n## Goals & Non-Goals\n- Goal: Reduce export time under 2 seconds.\n- Non-goal: Real-time multiplayer editing in v1.\n\n## Requirements\n1. Must support DOCX, XLSX, PPTX, and PDF exports.\n2. Must run entirely inside the browser tab.\n\n## Success Metrics\n- Task completion rate\n- Weekly active exports',
  },
  {
    id: 'sow',
    name: 'Statement of Work (SOW)',
    category: 'Business',
    summary: 'Project boundaries, acceptance criteria, and payment schedule.',
    content: '# Statement of Work\n\n## Parties & Effective Date\nClient: [Client Name] | Provider: [Provider Name] | Date: [Date]\n\n## Scope of Work\n- Phase 1: Discovery & Wireframes\n- Phase 2: Build & QA\n- Phase 3: Launch Support\n\n## Acceptance Criteria\nDeliverables are accepted upon written sign-off within 5 business days.\n\n## Fees & Payment Schedule\n- 40% on kickoff\n- 40% on beta delivery\n- 20% on final sign-off',
  },
  {
    id: 'qbr',
    name: 'Quarterly Business Review',
    category: 'Business',
    summary: 'Executive KPIs, wins, risks, and next-quarter priorities.',
    content: '# Quarterly Business Review\n\n## Executive Snapshot\nSummarize headline revenue, adoption, and customer health.\n\n## Key Wins\n- Shipped v2 workflow\n- Reduced support volume by 18%\n\n## Risks & Mitigations\n- Risk: Onboarding drop-off → Action: Add starter templates\n\n## Next Quarter Priorities\n1. Priority A\n2. Priority B',
  },
  {
    id: 'postmortem',
    name: 'Incident Postmortem',
    category: 'Engineering',
    summary: 'Blameless timeline, root cause, impact, and follow-ups.',
    content: '# Incident Postmortem\n\n## Summary\n- Date / Duration: [Date], [Duration]\n- Severity: SEV-2\n- Customer Impact: [Brief description]\n\n## Timeline\n- 10:02 UTC — Alert triggered\n- 10:15 UTC — Mitigation deployed\n- 10:28 UTC — Full recovery verified\n\n## Root Cause\nExplain the triggering change and missing safeguard.\n\n## Action Items\n- [ ] Add automated regression check\n- [ ] Update runbook alerting threshold',
  },
  {
    id: 'nda-draft',
    name: 'Simple NDA Draft',
    category: 'Legal',
    summary: 'Basic mutual confidentiality starter (review with counsel).',
    content: '# Mutual Non-Disclosure Agreement (Draft)\n\n> Draft template for discussion only — have qualified legal counsel review before signing.\n\n## Parties\nBetween [Party A] and [Party B], effective [Date].\n\n## Confidential Information\nNon-public business, technical, or financial information marked or reasonably understood to be confidential.\n\n## Obligations\nEach party agrees to use Confidential Information only to evaluate the proposed relationship and protect it with reasonable care.\n\n## Term\nThis agreement remains in effect for 2 years from the Effective Date.',
  },
  {
    id: 'payment-reminder',
    name: 'Payment Reminder',
    category: 'Finance',
    summary: 'Polite overdue invoice follow-up with payment details.',
    content: '# Payment Reminder\n\nHello [Client Name],\n\nThis is a friendly reminder that invoice **[INV-XXXX]** for **[Amount]**, due on **[Due Date]**, remains open.\n\n## Payment Details\n- Reference: [INV-XXXX]\n- Method: [Bank transfer / ACH / Wire]\n\nIf payment has already been sent, please disregard this note. Let us know if you need another copy of the invoice.\n\nThank you,\n[Your Name]',
  },
  {
    id: 'offer-letter',
    name: 'Job Offer Letter',
    category: 'HR & Career',
    summary: 'Role, compensation, start date, and acceptance block.',
    content: '# Employment Offer Letter\n\nDear [Candidate Name],\n\nWe are excited to offer you the position of **[Job Title]** at **[Company Name]**, reporting to **[Manager Name]**.\n\n## Offer Summary\n- Start Date: [Date]\n- Compensation: [Annual Salary / Rate]\n- Work Arrangement: [Remote / Hybrid / On-site]\n\nPlease confirm your acceptance by signing below before [Expiry Date].',
  },
  {
    id: 'onboarding',
    name: 'Onboarding Checklist',
    category: 'HR & Career',
    summary: 'First-day, week-one, and 30-day ramp-up tasks.',
    content: '# Employee Onboarding Checklist\n\n## Day 1\n- [ ] Configure email, SSO, and chat\n- [ ] Welcome sync with manager\n\n## Week 1\n- [ ] Local development environment setup\n- [ ] Review architecture & product docs\n- [ ] Complete first starter task\n\n## First 30 Days\n- [ ] Ship first production feature\n- [ ] 30-day feedback check-in',
  },
  {
    id: 'press-release',
    name: 'Press Release',
    category: 'Marketing',
    summary: 'Headline, dateline, quote, availability, and media contact.',
    content: '# [Company] Announces [Product / Milestone]\n\n**[CITY, Date]** — Summarize the announcement in one crisp sentence stating what launched and why it matters.\n\n## Why It Matters\nShare 2–3 sentences describing the problem solved and user benefit.\n\n> “Add a memorable executive or customer quote here.”\n> — [Name, Title]\n\n## Availability\nExplain how readers can try the release today.\n\n## Media Contact\n[Name] · [Email] · [Website]',
  },
  {
    id: 'weekly-status',
    name: 'Weekly Status Report',
    category: 'Project',
    summary: 'Red/amber/green health, completed work, blockers, next steps.',
    content: '# Weekly Status Report\n\n**Status:** On Track\n**Week Ending:** [Date]\n\n## Completed This Week\n- Finished milestone A\n- Resolved top QA issues\n\n## Next Week\n- Start milestone B\n- Prepare stakeholder demo\n\n## Blockers & Risks\n- None at this time',
  },
] as const
