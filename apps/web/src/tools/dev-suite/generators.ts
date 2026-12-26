import { formatJsonText } from './json-text'

export type HttpTarget = 'axios' | 'fetch' | 'curl' | 'httpie'
export type HttpRequest = { method: string; url: string; body: string }

const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`
const jsQuote = (text: string) => `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`

/** Generate a runnable request. GET and HEAD never carry a body: fetch throws and curl would change the request. */
export function generateHttpCode(target: HttpTarget, { method, url, body }: HttpRequest): string {
  const address = url.trim()
  try { if (!/^https?:$/.test(new URL(address).protocol)) throw new Error() }
  catch { throw new Error('Enter a full HTTP or HTTPS URL.') }
  const sends = body.trim() !== '' && method !== 'GET' && method !== 'HEAD'
  let json = ''
  if (sends) {
    try { json = formatJsonText(body) } catch { throw new Error('The body is not valid JSON.') }
  }
  const compact = sends ? formatJsonText(body, 0) : ''
  if (target === 'curl') {
    return [`curl${/[[\]{}]/.test(address) ? ' -g' : ''} ${method === 'HEAD' ? '-I' : `-X ${method}`} ${shellQuote(address)}`,
      ...(sends ? [`-H 'Content-Type: application/json'`, `--data-raw ${shellQuote(compact)}`] : [])].join(' \\\n  ')
  }
  if (target === 'httpie') return `http${sends ? ` --raw ${shellQuote(compact)}` : ' --ignore-stdin'} ${method} ${shellQuote(address)}${sends ? ' Content-Type:application/json' : ''}`
  const indent = (text: string) => text.replace(/\n/g, '\n  ')
  if (target === 'axios') {
    // An object literal would round long numbers, so those bodies stay text.
    const literal = !/\d{16,}/.test(json) && !json.includes('__proto__')
    return `const res = await axios({\n  method: ${jsQuote(method.toLowerCase())},\n  url: ${jsQuote(address)}${sends ? `,\n  headers: { 'Content-Type': 'application/json' },\n  data: ${literal ? indent(json) : jsQuote(compact)}` : ''}\n});\nconsole.log(res.data);`
  }
  return `const res = await fetch(${jsQuote(address)}, {\n  method: ${jsQuote(method)}${sends ? `,\n  headers: { 'Content-Type': 'application/json' },\n  body: ${jsQuote(compact)}` : ''}\n});\nif (!res.ok) throw new Error(\`HTTP \${res.status}\`);\nconst data = await res.text();`
}

const round = (value: number, digits = 4) => Number(value.toFixed(digits))

/** Fluid size that is exactly `min` at the narrow viewport and `max` at the wide one. */
export function buildClamp(minPx: number, maxPx: number, minViewport: number, maxViewport: number, root = 16): string {
  if (![minPx, maxPx, minViewport, maxViewport, root].every(n => Number.isFinite(n) && n > 0)) throw new Error('Enter sizes and viewport widths above 0.')
  if (minPx > maxPx) throw new Error('The minimum size must not be larger than the maximum size.')
  if (minViewport >= maxViewport) throw new Error('The narrow viewport must be smaller than the wide viewport.')
  const slope = (maxPx - minPx) / (maxViewport - minViewport), intercept = minPx - slope * minViewport
  return `clamp(${round(minPx / root)}rem, ${round(intercept / root)}rem + ${round(slope * 100)}vw, ${round(maxPx / root)}rem)`
}

const FIRST = ['Ada', 'Grace', 'Alan', 'Katherine', 'Linus', 'Margaret', 'Edsger', 'Radia', 'Tim', 'Barbara']
const LAST = ['Lovelace', 'Hopper', 'Turing', 'Johnson', 'Torvalds', 'Hamilton', 'Dijkstra', 'Perlman', 'Berners-Lee', 'Liskov']
const CITIES = ['Lisbon', 'Nairobi', 'Osaka', 'Pune', 'Quito', 'Oslo', 'Hanoi', 'Toronto']
const WORDS = ['amber', 'river', 'signal', 'paper', 'quiet', 'harbor', 'copper', 'meadow', 'orbit', 'lantern']

/** Sample records. A field's name decides its value, for example `email`, `createdAt` or `price`. */
export function generateMockJson(fieldList: string, count: number, random: () => number = Math.random): string {
  const fields = [...new Set(fieldList.split(/[\s,]+/).filter(Boolean))]
  if (!fields.length) throw new Error('Enter at least one field name.')
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('Choose between 1 and 1,000 records.')
  const int = (max: number) => Math.floor(random() * max), pick = <T,>(list: T[]) => list[int(list.length)]
  const records = Array.from({ length: count }, (_, index) => {
    const first = pick(FIRST), last = pick(LAST)
    const value = (field: string): unknown => {
      const name = field.toLowerCase()
      if (/uuid|guid/.test(name)) return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => (char === 'x' ? int(16) : 8 + int(4)).toString(16))
      if (name === 'id') return index + 1
      if (/email/.test(name)) return `${first}.${last}${index + 1}@example.com`.toLowerCase()
      if (/first/.test(name)) return first
      if (/last|surname/.test(name)) return last
      if (/user_?name|login|handle/.test(name)) return `${first.toLowerCase()}${index + 1}`
      if (/name|author|owner/.test(name)) return `${first} ${last}`
      if (/^(?:is|has)[A-Z_]/.test(field) || /active|enabled|verified/.test(name)) return random() < .5
      if (/date|time|(?:created|updated)_?(?:at|on)$/.test(name) || /[a-z]At$/.test(field)) return new Date(Date.UTC(2025, 0, 1) + int(365 * 86400) * 1000).toISOString()
      if (/price|amount|total|cost/.test(name)) return round(random() * 500, 2)
      if (name === 'age') return 18 + int(60)
      if (/count|quantity|qty|score|number|stock/.test(name)) return int(100)
      if (/city|location/.test(name)) return pick(CITIES)
      if (/phone|mobile/.test(name)) return `+1-555-01${String(int(100)).padStart(2, '0')}`
      if (/url|website|link/.test(name)) return `https://example.com/${pick(WORDS)}-${index + 1}`
      if (/tags|labels/.test(name)) return [pick(WORDS), pick(WORDS)]
      return `${pick(WORDS)} ${pick(WORDS)}`
    }
    return Object.fromEntries(fields.map(field => [field, value(field)]))
  })
  return JSON.stringify(records, null, 2)
}

/** A name git accepts (see git-check-ref-format). */
export function branchName(type: string, summary: string): string {
  const slug = summary.normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
  if (!slug) throw new Error('Enter a summary containing letters or numbers.')
  return `${type}/${slug}`
}

export function commitMessage(type: string, scope: string, summary: string, body: string, breaking: boolean): string {
  const subject = summary.replace(/\s+/g, ' ').trim(), cleanScope = scope.trim()
  if (!subject) throw new Error('Enter a summary of the change.')
  if (/[()\s:]/.test(cleanScope)) throw new Error('A scope is one word, without spaces, colons or parentheses.')
  return `${type}${cleanScope ? `(${cleanScope})` : ''}${breaking ? '!' : ''}: ${subject}${body.trim() ? `\n\n${body.trim()}` : ''}`
}
