import type { JsonValue } from '../data/data-core'

// Numbers a double cannot hold travel through queries as tagged strings so the
// result shows the digits from the source document.
const EXACT = '\u0000number:'
const significant = (raw: string) => raw.replace(/^-/, '').replace(/e.*$/i, '').replace('.', '').replace(/^0+|0+$/g, '')
export function losesPrecision(raw: string) {
  const value = Number(raw)
  if (!Number.isFinite(value) || (value === 0 && significant(raw))) return true
  return significant(raw).length > 15 && significant(String(value)) !== significant(raw)
}
export function toPlain(node: JsonValue): unknown {
  switch (node.kind) {
    case 'object': return Object.fromEntries(node.entries.map(([key, value]) => [key, toPlain(value)]))
    case 'array': return node.items.map(toPlain)
    case 'number': return losesPrecision(node.value) ? EXACT + node.value : Number(node.value)
    case 'null': return null
    default: return node.value
  }
}
export function fromPlain(value: unknown): JsonValue {
  if (value === null || value === undefined) return { kind: 'null' }
  if (typeof value === 'number') return { kind: 'number', value: String(value) }
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  if (typeof value === 'string') return value.startsWith(EXACT) ? { kind: 'number', value: value.slice(EXACT.length) } : { kind: 'string', value }
  if (Array.isArray(value)) return { kind: 'array', items: value.map(fromPlain) }
  return { kind: 'object', entries: Object.entries(value).map(([key, child]) => [key, fromPlain(child)]) }
}

/** Evaluate common JSONPath selectors without evaluating JavaScript expressions. */
type Selector =
  | { kind: 'property'; name: string }
  | { kind: 'recursive'; name: string }
  | { kind: 'index'; index: number }
  | { kind: 'wildcard' }
  | { kind: 'filter'; path: string[]; operator?: string; value?: unknown }

function literal(source: string): unknown {
  const text = source.trim()
  if (text.startsWith("'") && text.endsWith("'")) {
    const body = text.slice(1, -1)
    if (/(^|[^\\])'/.test(body)) throw new Error('Invalid quoted filter value.')
    return body.replace(/\\(['\\nrt])/g, (_match, character: string) => ({ n: '\n', r: '\r', t: '\t' }[character] ?? character))
  }
  try {
    const value: unknown = JSON.parse(text)
    if (value !== null && typeof value === 'object') throw new Error()
    return typeof value === 'number' && losesPrecision(text) ? EXACT + text : value
  } catch { throw new Error('Filter values must be strings, numbers, true, false or null.') }
}

function parsePath(expression: string): Selector[] {
  const source = expression.trim()
  if (!source.startsWith('$')) throw new Error('A JSONPath must start with $.')
  const selectors: Selector[] = []
  let index = 1
  while (index < source.length) {
    if (selectors.length >= 100) throw new Error('The query contains too many selectors.')
    if (source[index] === '.') {
      index++
      const recursive = source[index] === '.'
      if (recursive) index++
      if (source[index] === '*' && !recursive) { selectors.push({ kind: 'wildcard' }); index++; continue }
      const match = /^[\p{L}_$][\p{L}\p{M}\p{N}_$-]*/u.exec(source.slice(index))
      if (!match) throw new Error(`Expected a property name at position ${index + 1}.`)
      selectors.push({ kind: recursive ? 'recursive' : 'property', name: match[0] })
      index += match[0].length
      continue
    }
    if (source[index] !== '[') throw new Error(`Unexpected character at position ${index + 1}.`)
    const start = ++index
    let quote = '', escaped = false
    while (index < source.length) {
      const ch = source[index]
      if (quote) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === ']') break
      index++
    }
    if (index === source.length) throw new Error('Missing closing bracket in the JSONPath.')
    const part = source.slice(start, index++).trim()
    if (part === '*') selectors.push({ kind: 'wildcard' })
    else if (/^-?\d+$/.test(part)) selectors.push({ kind: 'index', index: Number(part) })
    else if (part.startsWith('"') || part.startsWith("'")) {
      const name = literal(part)
      if (typeof name !== 'string') throw new Error('A bracket property must be a string.')
      selectors.push({ kind: 'property', name })
    } else {
      const filter = /^\?\(\s*@((?:\.[\p{L}_$][\p{L}\p{M}\p{N}_$-]*)+)(?:\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+?))?\s*\)$/u.exec(part)
      if (!filter) throw new Error('Unsupported bracket selector. Use a property, index, wildcard, or simple filter.')
      selectors.push({ kind: 'filter', path: filter[1].slice(1).split('.'), operator: filter[2], value: filter[2] ? literal(filter[3]) : undefined })
    }
  }
  return selectors
}

function property(value: unknown, name: string): unknown {
  return value !== null && typeof value === 'object' && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name] : undefined
}

const numberOf = (value: unknown) => typeof value === 'number' ? value
  : typeof value === 'string' && value.startsWith(EXACT) ? Number(value.slice(EXACT.length)) : undefined

function filterMatches(item: unknown, selector: Extract<Selector, { kind: 'filter' }>) {
  let result = item
  for (const name of selector.path) result = property(result, name)
  if (!selector.operator) return Boolean(result)
  if (result === undefined) return false
  const target = selector.value
  switch (selector.operator) {
    case '==': case '===': return result === target
    case '!=': case '!==': return result !== target
    default: {
      const left = numberOf(result), right = numberOf(target)
      if (left === undefined || right === undefined) return false
      return selector.operator === '>' ? left > right : selector.operator === '>=' ? left >= right : selector.operator === '<' ? left < right : left <= right
    }
  }
}

export function queryJsonPath(root: unknown, expression: string): unknown[] {
  let current: unknown[] = [root]
  for (const selector of parsePath(expression)) {
    const next: unknown[] = []
    const add = (value: unknown) => {
      if (value !== undefined) next.push(value)
      if (next.length > 10_000) throw new Error('The query matched more than 10,000 values.')
    }
    for (const value of current) {
      if (selector.kind === 'property') add(property(value, selector.name))
      else if (selector.kind === 'index') {
        if (Array.isArray(value)) add(value[selector.index < 0 ? value.length + selector.index : selector.index])
      } else if (selector.kind === 'wildcard') {
        if (value !== null && typeof value === 'object') Object.values(value).forEach(add)
      } else if (selector.kind === 'filter') {
        if (Array.isArray(value)) value.filter(item => filterMatches(item, selector)).forEach(add)
      } else {
        const stack = [value]
        let visited = 0
        while (stack.length) {
          const node = stack.pop()
          if (node === null || typeof node !== 'object') continue
          if (++visited > 300_000) throw new Error('The query is too large to process.')
          const entries = Object.entries(node)
          for (const [name, child] of entries) if (name === selector.name) add(child)
          for (let i = entries.length - 1; i >= 0; i--) stack.push(entries[i][1])
        }
      }
    }
    current = next
  }
  return current
}
