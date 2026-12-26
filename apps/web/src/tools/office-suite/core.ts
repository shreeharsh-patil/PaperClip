/**
 * Pure spreadsheet formula evaluator and document/letter builders for OfficeSuite.
 */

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
  const tokens = source.match(/\s*(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|"[^"]*"|\$?[A-Za-z]{1,3}\$?\d+(?![A-Za-z\d(])|[A-Za-z]+|[-+*/^%(),:])/gi)?.map(token => token.trim()) ?? []
  if (tokens.join('') !== source.replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '') || !tokens.length) throw new FormulaError('#ERR')
  let at = 0
  const fail = (): never => { throw new FormulaError('#ERR') }
  const take = (token: string) => tokens[at] === token ? (at++, true) : false
  const need = (token: string) => { if (!take(token)) fail() }
  const cell = (token: string | undefined) => token ? parseCellRef(token.replace(/\$/g, '')) : null
  const number = (value: Value) => typeof value === 'number' ? value : value === '' ? 0 : asNumber(value) ?? (() => { throw new FormulaError('#VALUE!') })()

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
    return [number(sum())]
  }
  const call = (name: string): Value => {
    need('(')
    const values = argument()
    while (take(',')) values.push(...argument())
    need(')')
    const nums = values.filter((value): value is number => typeof value === 'number')
    const total = nums.reduce((a, b) => a + b, 0)
    switch (name.toUpperCase()) {
      case 'SUM': return clean(total)
      case 'COUNT': return nums.length
      case 'AVG': case 'AVERAGE': if (!nums.length) throw new FormulaError('#DIV/0'); return clean(total / nums.length)
      case 'MIN': return nums.reduce((a, b) => Math.min(a, b), nums[0] ?? 0)
      case 'MAX': return nums.reduce((a, b) => Math.max(a, b), nums[0] ?? 0)
      case 'ABS': return Math.abs(nums[0] ?? fail())
      case 'ROUND': { const value = nums[0] ?? fail(), scale = 10 ** Math.max(-12, Math.min(12, Math.trunc(nums[1] ?? 0))); return clean(Math.sign(value) * Math.round(Number((Math.abs(value) * scale).toPrecision(15))) / scale) }
      default: throw new FormulaError('#NAME?')
    }
  }
  const primary = (): Value => {
    const token = tokens[at++] ?? fail()
    if (token === '(') { const value = sum(); need(')'); return value }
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
  const value = sum()
  if (at < tokens.length) fail()
  return value === '' ? 0 : value
}

type Memo = Map<string, Value | FormulaError>
/** What a cell shows. Pass one `memo` when reading many cells of the same grid. */
export function resolveCell(grid: string[][], row: number, col: number, memo: Memo = new Map()): string {
  const raw = grid[row]?.[col] ?? ''
  if (!raw.startsWith('=')) return raw
  try { return String(evaluate(grid, row, col, new Set(), memo)) }
  catch (cause) { return cause instanceof FormulaError ? cause.message : cause instanceof RangeError ? '#REF!' : '#ERR' }
}

export function gridToCsv(grid: string[][], evaluated = false): string {
  const memo: Memo = new Map()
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
} as const

export const DOCUMENT_TEMPLATES = [
  {
    id: 'project-brief',
    name: 'Project Brief',
    content: '# Project Brief\n\n## Objective\nState the problem, target users, and measurable outcome.\n\n## Scope\n- Deliverable 1\n- Deliverable 2\n- Out of scope items\n\n## Timeline & Owners\n- Week 1: Discovery and architecture\n- Week 2: Implementation and QA',
  },
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    content: '# Weekly Sync Notes\n\n## Attendees\n- Name 1\n- Name 2\n\n## Decisions\n- Approved Q3 scope and release checklist\n\n## Action Items\n- [ ] Owner: Confirm launch checklist by Friday',
  },
  {
    id: 'sop',
    name: 'Standard Operating Procedure',
    content: '# Standard Operating Procedure\n\n## Purpose\nDefine repeatable steps for release verification.\n\n## Prerequisites\n- Node.js 22+ installed\n- Clean test pass\n\n## Procedure\n1. Run unit and E2E suites.\n2. Verify staging deployment headers.\n3. Sign off release notes.',
  },
  {
    id: 'proposal',
    name: 'Client Proposal',
    content: '# Service Proposal\n\n## Executive Summary\nOutline the client goal and proposed engagement model.\n\n## Deliverables\n- Architecture review\n- Implementation sprints\n- Documentation & handoff\n\n## Investment & Schedule\nDetail milestones and payment terms.',
  },
] as const
