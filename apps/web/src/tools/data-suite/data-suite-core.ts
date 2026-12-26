// Pure local Data & File-Encryption utilities
import { csvTable, formatJson, jsonTable, parseCsv, parseJson, selectRows, serializeCsv, tableToJson, type Delimiter, type JsonValue } from '../data/data-core'
import { losesPrecision } from './json-path'

export function parseCsvSimple(text: string, delimiter = ','): string[][] {
  if (![',', ';', '\t', '|'].includes(delimiter)) throw new Error('Choose a supported delimiter.')
  return parseCsv(text, delimiter as Delimiter)
}

export function csvToJsonObjects(text: string, delimiter = ','): Record<string, string | null>[] {
  const rows = parseCsvSimple(text, delimiter)
  if (rows.length < 2) return []
  return JSON.parse(formatJson(tableToJson(csvTable(rows, true)), 0)) as Record<string, string | null>[]
}

/** Rows without the blank lines between or after records. */
export function csvRecords(text: string, delimiter: string): string[][] {
  const rows = parseCsvSimple(text, delimiter)
  return rows.some(row => row.length > 1) ? rows.filter(row => row.length > 1 || row[0] !== '') : rows
}

/** Formats the rows directly so column order and long numbers survive. */
export function csvToJsonText(rows: string[][], detectTypes = false): string {
  if (!rows.length) throw new Error('Enter CSV data with a heading row.')
  const root = tableToJson(csvTable(rows, true))
  if (detectTypes && root.kind === 'array') for (const item of root.items) if (item.kind === 'object') {
    item.entries = item.entries.map(([key, value]) => {
      if (value.kind !== 'string') return [key, value]
      const cell = value.value.trim()
      if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(cell)) return [key, { kind: 'number', value: cell }]
      if (/^(?:true|false)$/i.test(cell)) return [key, { kind: 'boolean', value: cell.toLowerCase() === 'true' }]
      return [key, cell === '' ? { kind: 'null' } : value]
    })
  }
  return formatJson(root, 2)
}

export function jsonObjectsToCsv(jsonText: string, protect = false): string {
  const table = jsonTable(parseJson(jsonText))
  return table.columns.length ? serializeCsv([table.columns, ...table.rows], ',', protect) : ''
}

const sqlText = (value: string) => `'${value.replace(/'/g, "''")}'`
function sqlInserts(table: string, headers: string[], rows: string[][]): string {
  const safeName = (name: string, fallback: string) => {
    const cleaned = name.replace(/[^\p{L}\p{N}_]/gu, '_').replace(/^_+$/, '') || fallback
    return /^\p{N}/u.test(cleaned) ? `_${cleaned}` : cleaned
  }
  const used = new Set<string>()
  const columns = headers.map((header, index) => {
    const base = safeName(header, `column_${index + 1}`)
    let name = base
    for (let suffix = 2; used.has(name.toLowerCase()); suffix++) name = `${base}_${suffix}`
    used.add(name.toLowerCase())
    return name
  }).join(', ')
  const target = safeName(table, 'records')
  return rows.map(row => `INSERT INTO ${target} (${columns}) VALUES (${row.join(', ')});`).join('\n')
}

export function rowsToSqlInsert(table: string, headers: string[], rows: string[][]): string {
  return sqlInserts(table, headers, rows.map(row => headers.map((_header, i) => sqlText(row[i] ?? ''))))
}

/** Uses every key found in the rows and keeps JSON types: numbers, TRUE/FALSE and NULL stay unquoted. */
export function jsonToSqlInsert(table: string, root: JsonValue): string {
  const items = root.kind === 'array' ? root.items : [root]
  if (!items.length || items.some(item => item.kind !== 'object')) throw new Error('SQL export needs a JSON object or an array of objects.')
  const objects = items.map(item => new Map(item.kind === 'object' ? item.entries : []))
  const headers = [...new Set(objects.flatMap(object => [...object.keys()]))]
  if (!headers.length) throw new Error('The JSON objects have no fields to export.')
  const literal = (node?: JsonValue) => !node || node.kind === 'null' ? 'NULL' : node.kind === 'number' ? node.value
    : node.kind === 'boolean' ? String(node.value).toUpperCase() : sqlText(node.kind === 'string' ? node.value : formatJson(node, 0))
  return sqlInserts(table, headers, objects.map(object => headers.map(header => literal(object.get(header)))))
}

export function validateCsvRows(rows: string[][]): string[] {
  if (!rows.length) return ['Enter CSV data to validate.']
  const problems: string[] = []
  const seen = new Map<string, number>()
  rows[0].forEach((header, index) => {
    if (!header.trim()) problems.push(`Column ${index + 1} has an empty header.`)
    if (seen.has(header)) problems.push(`Duplicate header ${JSON.stringify(header)} in columns ${seen.get(header)! + 1} and ${index + 1}.`)
    else seen.set(header, index)
  })
  rows.slice(1).forEach((row, index) => {
    if (row.length === 1 && row[0] === '' && rows[0].length > 1) problems.push(`Row ${index + 2} is blank.`)
    else if (row.length !== rows[0].length) problems.push(`Row ${index + 2} has ${row.length} fields; expected ${rows[0].length}.`)
  })
  return problems
}

export function splitCsvColumn(rows: string[][], column: number, separator: string): string[][] {
  if (!rows.length) return []
  if (column < 0 || column >= rows[0].length) throw new Error('Choose a column to split.')
  if (!separator) throw new Error('Enter a separator to split on.')
  const parts = rows.slice(1).map(row => (row[column] ?? '').split(separator))
  const count = parts.reduce((max, row) => Math.max(max, row.length), 1)
  if (rows[0].length + count - 1 > 512) throw new Error('Splitting would create more than 512 columns.')
  const header = rows[0][column] || `Column ${column + 1}`
  const headings = Array.from({ length: count }, (_, i) => count === 1 ? header : `${header}_${i + 1}`)
  return [[...rows[0].slice(0, column), ...headings, ...rows[0].slice(column + 1)], ...rows.slice(1).map((row, i) => {
    const before = Array.from({ length: column }, (_, index) => row[index] ?? '')
    return [...before, ...Array.from({ length: count }, (_, j) => parts[i][j] ?? ''), ...row.slice(column + 1)]
  })]
}

export function mergeCsvColumns(rows: string[][], first: number, second: number, separator: string): string[][] {
  if (!rows.length) return []
  if (first < 0 || second < 0 || first >= rows[0].length || second >= rows[0].length || first === second) {
    throw new Error('Choose two different columns to merge.')
  }
  const place = Math.min(first, second)
  return rows.map((row, index) => {
    const combined = index === 0 ? `${rows[0][first] || `Column ${first + 1}`}_${rows[0][second] || `Column ${second + 1}`}` : `${row[first] ?? ''}${separator}${row[second] ?? ''}`
    const padded = [...row]
    while (padded.length <= Math.max(first, second)) padded.push('')
    const next = padded.filter((_value, i) => i !== first && i !== second)
    next.splice(place, 0, combined)
    return next
  })
}

export function sortFilterCsv(rows: string[][], column: number, descending: boolean, query: string, filterColumn: number): string[][] {
  if (!rows.length) return []
  const data = filterColumn < 0 ? selectRows(rows.slice(1), query, null) : rows.slice(1).filter(row => (row[filterColumn] ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  return [rows[0], ...selectRows(data, '', column < 0 ? null : { column, descending })]
}

const pathKey = (key: string) => key.replace(/[\\.[\]]/g, '\\$&')

/** Flatten objects and arrays to one level. Keys use dots and [index]; special characters in a key are backslash-escaped, so nothing collides. */
export function flattenNode(root: JsonValue): JsonValue {
  const entries: [string, JsonValue][] = []
  const visit = (node: JsonValue, path: string, top: boolean) => {
    if (node.kind === 'object' && (node.entries.length || top)) {
      for (const [key, value] of node.entries) visit(value, top ? pathKey(key) : `${path}.${pathKey(key)}`, false)
    } else if (node.kind === 'array' && node.items.length) {
      node.items.forEach((value, index) => visit(value, `${path}[${index}]`, false))
    } else entries.push([top ? 'value' : path, node])
  }
  visit(root, '', true)
  return { kind: 'object', entries }
}

type Slot = { leaf: JsonValue } | { keys: Map<string, Slot> } | { items: Map<number, Slot> }
function splitPath(path: string): (string | number)[] {
  const parts: (string | number)[] = []
  let key = '', pending = true
  for (let i = 0; i < path.length; i++) {
    const char = path[i]
    if (char === '\\' && i + 1 < path.length) { key += path[++i]; pending = true }
    else if (char === '.') {
      if (pending) parts.push(key)
      key = ''; pending = true
    } else if (char === '[') {
      const index = /^\[(\d{1,6})\](?=$|[.[])/.exec(path.slice(i))
      if (!index) { key += char; pending = true; continue }
      if (key || (pending && i > 0)) parts.push(key)
      parts.push(Number(index[1]))
      key = ''; pending = false
      i += index[0].length - 1
    } else { key += char; pending = true }
  }
  if (pending) parts.push(key)
  return parts
}

export function unflattenNode(flat: JsonValue): JsonValue {
  if (flat.kind !== 'object') throw new Error('Unflatten needs a JSON object whose keys are paths, such as {"user.name": "Ada"}.')
  let root: Slot | undefined
  for (const [path, leaf] of flat.entries) {
    const parts = splitPath(path)
    if (parts.length > 90) throw new Error('A path is nested more than 90 levels.')
    const conflict = () => new Error(`Conflicting paths for ${path}.`)
    let attach = (slot: Slot) => { root = slot }
    let current: Slot | undefined = root
    for (const part of parts) {
      if (!current) attach(current = typeof part === 'number' ? { items: new Map() } : { keys: new Map() })
      if (typeof part === 'number') {
        if (!('items' in current)) throw conflict()
        const items: Map<number, Slot> = current.items
        attach = slot => { items.set(part, slot) }
        current = items.get(part)
      } else {
        if (!('keys' in current)) throw conflict()
        const keys: Map<string, Slot> = current.keys
        attach = slot => { keys.set(part, slot) }
        current = keys.get(part)
      }
    }
    if (current) throw conflict()
    attach({ leaf })
  }
  const build = (slot: Slot): JsonValue => {
    if ('leaf' in slot) return slot.leaf
    if ('keys' in slot) return { kind: 'object', entries: [...slot.keys].map(([key, value]) => [key, build(value)]) }
    return { kind: 'array', items: Array.from({ length: slot.items.size }, (_, index) => {
      const item = slot.items.get(index)
      if (!item) throw new Error(`Array indexes must run from 0 without gaps; [${index}] is missing.`)
      return build(item)
    }) }
  }
  return root ? build(root) : { kind: 'object', entries: [] }
}

export function sortNode(node: JsonValue): JsonValue {
  if (node.kind === 'array') return { kind: 'array', items: node.items.map(sortNode) }
  if (node.kind !== 'object') return node
  return { kind: 'object', entries: node.entries.map(([key, value]): [string, JsonValue] => [key, sortNode(value)]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) }
}

const plain = (node: JsonValue) => JSON.parse(formatJson(node, 0)) as Record<string, unknown>
const toNode = (value: unknown) => parseJson(JSON.stringify(value))
export const flattenJson = (value: unknown) => plain(flattenNode(toNode(value)))
export const unflattenJson = (flat: Record<string, unknown>) => plain(unflattenNode(toNode(flat)))
export const sortJsonKeys = (value: unknown): unknown => plain(sortNode(toNode(value)))

/** Structural comparison: object key order is ignored, array order is significant. */
export function diffJson(before: JsonValue, after: JsonValue): string[] {
  const out: string[] = []
  const text = (node: JsonValue) => formatJson(node, 0)
  const step = (path: string, key: string) => /^[\p{L}_$][\p{L}\p{N}_$-]*$/u.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`
  const visit = (a: JsonValue | undefined, b: JsonValue | undefined, path: string) => {
    if (!a) { out.push(`+ ${path}: ${text(b!)}`); return }
    if (!b) { out.push(`- ${path}: ${text(a)}`); return }
    if (a.kind === 'object' && b.kind === 'object') {
      const left = new Map(a.entries), right = new Map(b.entries)
      for (const key of new Set([...left.keys(), ...right.keys()])) visit(left.get(key), right.get(key), step(path, key))
    } else if (a.kind === 'array' && b.kind === 'array') {
      for (let i = 0; i < Math.max(a.items.length, b.items.length); i++) visit(a.items[i], b.items[i], `${path}[${i}]`)
    } else if (a.kind === 'number' && b.kind === 'number' && !losesPrecision(a.value) && !losesPrecision(b.value)) {
      if (Number(a.value) !== Number(b.value)) out.push(`~ ${path}: ${a.value} → ${b.value}`)
    } else if (text(a) !== text(b)) out.push(`~ ${path}: ${text(a)} → ${text(b)}`)
  }
  visit(before, after, '$')
  return out
}

/** Accepts a quoted JSON string literal or the bare text between the quotes. */
export function unescapeJson(input: string): string {
  const text = input.trim()
  if (!text) throw new Error('Enter an escaped JSON string.')
  const quoted = text.length > 1 && text.startsWith('"') && text.endsWith('"')
  const node = (() => {
    try { return parseJson(quoted ? text : `"${text}"`) }
    catch { throw new Error('This is not an escaped JSON string. Inner quotes must be written as \\" and line breaks as \\n.') }
  })()
  return node.kind === 'string' ? node.value : text
}

export function inferJsonSchema(val: unknown): Record<string, unknown> {
  if (val === null) return { type: 'null' }
  if (Array.isArray(val)) {
    const schemas = [...new Map(val.map(item => { const schema = inferJsonSchema(item); return [JSON.stringify(schema), schema] })).values()]
    return { type: 'array', items: schemas.length === 0 ? {} : schemas.length === 1 ? schemas[0] : { anyOf: schemas } }
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
    return {
      type: 'object',
      properties: Object.fromEntries(entries.map(([k, v]) => [k, inferJsonSchema(v)])),
      required: entries.map(([k]) => k),
    }
  }
  return { type: typeof val }
}

export function computeStats(nums: number[]) {
  if (!nums.length) throw new Error('Enter at least one number.')
  if (nums.some(n => !Number.isFinite(n))) throw new Error('Enter only finite numbers.')
  const sorted = [...nums].sort((a, b) => a - b)
  const sum = sorted.reduce((a, b) => a + b, 0)
  const mean = sum / sorted.length
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const variance = sorted.reduce((s, x) => s + (x - mean) ** 2, 0) / sorted.length
  const stdDev = Math.sqrt(variance)
  if (!Number.isFinite(sum) || !Number.isFinite(variance)) throw new Error('These numbers are too large to summarise.')
  const frequency = new Map<number, number>()
  for (const n of sorted) frequency.set(n, (frequency.get(n) ?? 0) + 1)
  const most = Math.max(...new Set(frequency.values()))
  const modes = most > 1 ? [...frequency].filter(([, count]) => count === most).map(([value]) => value) : []
  // Sample figures divide by n - 1 and are undefined for one value.
  const sampleVariance = sorted.length > 1 ? variance * sorted.length / (sorted.length - 1) : undefined
  const pct = (p: number) => percentile(sorted, p)
  return {
    count: sorted.length, sum, mean, median, min: sorted[0], max: sorted[sorted.length - 1], variance, stdDev,
    sampleVariance, sampleStdDev: sampleVariance === undefined ? undefined : Math.sqrt(sampleVariance), modes,
    p25: pct(25), p75: pct(75), p90: pct(90), p95: pct(95),
  }
}

/** Linear interpolation between closest ranks (Excel PERCENTILE.INC, NumPy default). Expects ascending values. */
export function percentile(sorted: number[], p: number) {
  if (!(p >= 0 && p <= 100)) throw new Error('Enter a percentile from 0 to 100.')
  const index = (sorted.length - 1) * p / 100
  const low = Math.floor(index)
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low)
}

const FILE_MARK = new TextEncoder().encode('PCF2') // files made before this mark existed used 100,000 rounds
const fileKey = async (passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number, use: KeyUsage) => {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [use])
}

export async function encryptBytesAesGcm(bytes: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await fileKey(passphrase, salt, 600_000, 'encrypt')
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.slice().buffer as ArrayBuffer))
  const out = new Uint8Array(32 + cipher.length)
  out.set(FILE_MARK, 0); out.set(salt, 4); out.set(iv, 20); out.set(cipher, 32)
  return out
}

export async function decryptBytesAesGcm(payload: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (payload.length < 29) throw new Error('Invalid encrypted file format.')
  const attempt = async (start: number, iterations: number) => {
    const key = await fileKey(passphrase, payload.slice(start, start + 16), iterations, 'decrypt')
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(start + 16, start + 28) }, key, payload.slice(start + 28).buffer as ArrayBuffer))
  }
  const marked = payload.length > 32 && FILE_MARK.every((byte, i) => payload[i] === byte)
  if (marked) { try { return await attempt(4, 600_000) } catch { /* an older file can start with these bytes by chance */ } }
  try { return await attempt(0, 100_000) } catch {
    // Web Crypto reports this with an empty message.
    throw new Error('Could not decrypt. The passphrase is wrong, or this file was not made with Encrypt File.')
  }
}
