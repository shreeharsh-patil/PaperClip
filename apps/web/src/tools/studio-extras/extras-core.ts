// Pure local Security, Design, and Social utilities (Web Crypto + deterministic formatters)

const WORDLIST = [
  'amber', 'anchor', 'apple', 'apron', 'arrow', 'aspen', 'atlas', 'autumn', 'badge', 'baker',
  'bamboo', 'banner', 'barley', 'basin', 'beacon', 'berry', 'birch', 'bison', 'blanket', 'blossom',
  'boulder', 'breeze', 'bridge', 'bronze', 'brook', 'cabin', 'cactus', 'canyon', 'canvas', 'cedar',
  'chalk', 'cherry', 'cinder', 'citrus', 'clover', 'cobalt', 'coffee', 'comet', 'compass', 'copper',
  'coral', 'cotton', 'crane', 'crater', 'cricket', 'crystal', 'cypress', 'dagger', 'daisy', 'delta',
  'desert', 'dolphin', 'dragon', 'drizzle', 'ember', 'emerald', 'falcon', 'feather', 'fennel', 'fern',
  'fiddle', 'fjord', 'flint', 'forest', 'fossil', 'fountain', 'frost', 'galaxy', 'garden', 'garnet',
  'geyser', 'ginger', 'glacier', 'granite', 'gravel', 'harbor', 'harvest', 'hazel', 'heather', 'heron',
  'horizon', 'indigo', 'island', 'ivory', 'jacket', 'jasper', 'juniper', 'kayak', 'kettle', 'kestrel',
  'lantern', 'laurel', 'lemon', 'lichen', 'linden', 'lizard', 'lotus', 'lumber', 'magnet', 'maple',
  'marble', 'meadow', 'meteor', 'mirror', 'monarch', 'mosaic', 'moss', 'mountain', 'nectar', 'nebula',
  'nickel', 'nutmeg', 'oasis', 'obsidian', 'ochre', 'olive', 'onyx', 'orchid', 'osprey', 'otter',
  'paddle', 'panther', 'papaya', 'pebble', 'pelican', 'pepper', 'petal', 'pewter', 'phoenix', 'pine',
  'planet', 'plaza', 'plum', 'pocket', 'poplar', 'prairie', 'prism', 'puffin', 'quartz', 'quiver',
  'rabbit', 'radish', 'raven', 'redwood', 'reef', 'ribbon', 'ridge', 'ripple', 'river', 'robin',
  'rocket', 'saffron', 'salmon', 'sandal', 'sapphire', 'saturn', 'scarlet', 'sequoia', 'shadow', 'shell',
  'sierra', 'silver', 'slate', 'sparrow', 'spruce', 'starling', 'summit', 'sunset', 'sycamore', 'tangerine',
  'thistle', 'thunder', 'timber', 'topaz', 'tulip', 'tundra', 'turtle', 'umbra', 'valley', 'velvet',
  'verbena', 'violet', 'walnut', 'willow', 'winter', 'wisteria', 'yarrow', 'zenith', 'zephyr', 'zircon',
]

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* Permission or focus refused: fall back to a selection copy. */ }
  const area = document.createElement('textarea')
  area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'
  document.body.append(area); area.select()
  try { return document.execCommand('copy') } catch { return false } finally { area.remove() }
}

/** Entropy of a generated passphrase in bits, assuming an attacker knows the word list and the settings. */
export function passphraseBits(words: number, addNumber: boolean) {
  return Math.floor(words * Math.log2(new Set(WORDLIST).size) + (addNumber ? Math.log2(90) : 0))
}

function randomInt(max: number): number {
  const arr = new Uint32Array(1)
  const limit = Math.floor(0x1_0000_0000 / max) * max
  let n = 0
  do {
    crypto.getRandomValues(arr)
    n = arr[0]
  } while (n >= limit)
  return n % max
}

export function generatePassphrase(words = 5, separator = '-', capitalize = true, addNumber = true): string {
  const count = Math.max(3, Math.min(12, Math.floor(words)))
  const picked = Array.from({ length: count }, () => {
    const w = WORDLIST[randomInt(WORDLIST.length)]
    return capitalize ? w[0].toUpperCase() + w.slice(1) : w
  })
  if (addNumber) picked[picked.length - 1] += String(randomInt(90) + 10)
  return picked.join(separator)
}

export function generateSecretKey(bytes = 32, format: 'hex' | 'base64' | 'base64url' | 'alnum' = 'hex'): string {
  const len = Math.max(8, Math.min(128, Math.floor(bytes)))
  const buf = new Uint8Array(len)
  crypto.getRandomValues(buf)
  if (format === 'hex') return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('')
  if (format === 'alnum') {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    return Array.from({ length: len }, () => chars[randomInt(chars.length)]).join('')
  }
  const b64 = btoa(String.fromCharCode(...buf))
  return format === 'base64url' ? b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b64
}

export function generatePins(digits = 6, count = 5, noRepeats = false): string[] {
  const len = Math.max(4, Math.min(12, Math.floor(digits)))
  const total = Math.max(1, Math.min(20, Math.floor(count)))
  return Array.from({ length: total }, () => {
    let out = ''
    for (let i = 0; i < len; i++) {
      let d = String(randomInt(10))
      if (noRepeats && i > 0) {
        while (d === out[i - 1]) d = String(randomInt(10))
      }
      out += d
    }
    return out
  })
}

export function decodeBase32(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = input.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '')
  // A dropped character would yield a plausible but wrong code, so refuse it instead.
  const invalid = clean.match(/[^A-Z2-7]/u)
  if (invalid) throw new Error(`“${invalid[0]}” is not a Base32 character. Secrets use only A–Z and 2–7.`)
  if (clean.length < 2) throw new Error('Enter a valid Base32 secret (A–Z, 2–7).')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch)
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(bytes)
}

export async function generateTotp(secretBase32: string, timestampMs = Date.now(), period = 30, digits = 6): Promise<{ code: string; remaining: number }> {
  const keyBytes = decodeBase32(secretBase32)
  const counter = Math.floor(timestampMs / 1000 / period)
  const counterBuf = new ArrayBuffer(8)
  const view = new DataView(counterBuf)
  view.setUint32(0, Math.floor(counter / 0x1_0000_0000), false)
  view.setUint32(4, counter >>> 0, false)
  const key = await crypto.subtle.importKey('raw', keyBytes.buffer as ArrayBuffer, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBuf))
  const offset = sig[sig.length - 1] & 0x0f
  const bin = ((sig[offset] & 0x7f) << 24) | ((sig[offset + 1] & 0xff) << 16) | ((sig[offset + 2] & 0xff) << 8) | (sig[offset + 3] & 0xff)
  const code = String(bin % Math.pow(10, digits)).padStart(digits, '0')
  const remaining = period - (Math.floor(timestampMs / 1000) % period)
  return { code, remaining }
}

export async function computeHmac(message: string, secret: string, algo: 'SHA-256' | 'SHA-384' | 'SHA-512'): Promise<string> {
  if (!secret) throw new Error('Enter a secret key.')
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: algo }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
  return Array.from(sig, b => b.toString(16).padStart(2, '0')).join('')
}

export interface RedactOptions {
  emails: boolean
  phones: boolean
  ssn: boolean
  cards: boolean
  ips: boolean
  custom: string
  replacement: string
}

function passesLuhn(value: string) {
  const digits = value.replace(/\D/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 && (d *= 2) > 9) d -= 9
    sum += d
  }
  return sum % 10 === 0 && !/^0+$/.test(digits)
}
function isIpv6(value: string) {
  const groups = value.split(':').filter(Boolean).length
  // Two bare groups such as 10:30 never reach here; requiring "::" or all eight groups keeps times and ratios.
  return value.includes('::') ? !value.includes(':::') && groups >= 1 && groups <= 7 : groups === 8
}

export function redactText(text: string, opts: RedactOptions): { output: string; count: number } {
  let count = 0
  // Text already replaced is held apart, so a custom term such as "email" cannot match inside a tag.
  let parts: { text: string; done?: boolean }[] = [{ text }]
  const sub = (re: RegExp, tag: string, accept: (match: string) => boolean = () => true) => {
    parts = parts.flatMap(part => {
      if (part.done) return [part]
      const next: typeof parts = []
      let from = 0
      for (const match of part.text.matchAll(re)) {
        if (!match[0] || !accept(match[0])) continue
        next.push({ text: part.text.slice(from, match.index) }, { text: opts.replacement || tag, done: true })
        from = match.index + match[0].length; count++
      }
      next.push({ text: part.text.slice(from) })
      return next
    })
  }
  if (opts.emails) sub(/[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/giu, '[EMAIL]')
  if (opts.ssn) sub(/(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])/g, '[SSN]')
  if (opts.ips) {
    sub(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w]|\.\d)/g, '[IP]', ip => ip.split('.').every(n => Number(n) <= 255))
    sub(/(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi, '[IP]', isIpv6)
  }
  if (opts.cards) sub(/(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, '[CARD]', passesLuhn)
  if (opts.phones) {
    sub(/(?<![\w.+-])\+\d(?:[\s().-]{0,2}\d){7,14}(?!\w)/g, '[PHONE]')
    sub(/(?<![\w.+-])(?:\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\w])/g, '[PHONE]')
  }
  for (const term of opts.custom.split(',').map(t => t.trim()).filter(Boolean).sort((a, b) => b.length - a.length)) {
    sub(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '[REDACTED]')
  }
  const out = parts.map(part => part.text).join('')
  return { output: out, count }
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : undefined
export const graphemes = (text: string) => segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text)

/** Post length by X's rules: links count 23, emoji and most non-Latin characters count 2. */
export function xLength(text: string): number {
  let total = 0
  const rest = text.normalize('NFC').replace(/https?:\/\/[^\s]+/gi, () => { total += 23; return '' })
  for (const cluster of graphemes(rest)) {
    if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(cluster) && !/^[\u00a9\u00ae]$/.test(cluster)) { total += 2; continue }
    for (const ch of cluster) {
      const cp = ch.codePointAt(0)!
      total += cp <= 0x10ff || (cp >= 0x2000 && cp <= 0x200d) || (cp >= 0x2010 && cp <= 0x201f) || (cp >= 0x2032 && cp <= 0x2037) ? 1 : 2
    }
  }
  return total
}

/** Splits at paragraph, then word boundaries. Every returned post fits maxLen, including its number. */
export function splitIntoThread(text: string, maxLen = 280, numbered = true): string[] {
  const clean = text.replace(/\r\n?/g, '\n').trim()
  if (!clean) return []
  const max = Math.max(20, Math.floor(maxLen))
  if (clean.length <= max) return [clean]
  const split = (limit: number) => {
    const posts: string[] = []
    let rest = clean
    while (rest.length > limit) {
      const window = rest.slice(0, limit + 1)
      // Prefer a paragraph break when it does not leave the post mostly empty.
      const paragraph = window.lastIndexOf('\n\n')
      let cut = paragraph >= limit / 2 ? paragraph : Math.max(window.lastIndexOf(' '), window.lastIndexOf('\n'))
      if (cut <= 0) {
        // One very long word: cut between whole characters.
        cut = 0
        for (const g of graphemes(rest.slice(0, limit + 32))) { if (cut + g.length > limit) break; cut += g.length }
        cut ||= limit
      }
      posts.push(rest.slice(0, cut).trimEnd())
      rest = rest.slice(cut).trimStart()
    }
    if (rest) posts.push(rest)
    return posts
  }
  if (!numbered) return split(max)
  // The counter gets wider as the thread grows, so size the reserve to the final count.
  for (let digits = 1; ; digits++) {
    const posts = split(Math.max(1, max - (4 + digits * 2)))
    if (String(posts.length).length <= digits) return posts.map((post, i) => `${post} (${i + 1}/${posts.length})`)
  }
}

/** Commas, semicolons, new lines and # separate tags. If any are present, spaces join a phrase into one tag. */
export function formatHashtags(raw: string, style: 'lower' | 'camel' = 'camel'): string {
  const phrases = /[,;\n#]/.test(raw) ? raw.split(/[,;\n#]+/) : raw.split(/\s+/)
  const seen = new Set<string>()
  const out: string[] = []
  for (const phrase of phrases) {
    const words = phrase.normalize('NFC').split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean)
    const tag = style === 'lower' ? words.join('').toLowerCase() : words.map(w => { const [first, ...rest] = Array.from(w); return first.toUpperCase() + rest.join('') }).join('')
    const key = tag.toLowerCase()
    // Platforms do not link tags that are only digits.
    if (!tag || /^[\p{N}_]+$/u.test(tag) || seen.has(key)) continue
    seen.add(key)
    out.push('#' + tag)
  }
  return out.join(' ')
}

export function formatSocialCaption(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim() === '' ? '\u2800' : line.trimEnd())
    .join('\n')
}

export function buildUtmUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl.trim())
  if (!/^https?:$/.test(url.protocol) || !url.hostname) throw new Error('Enter a web address starting with https:// or http://')
  for (const [k, v] of Object.entries(params)) {
    if (v.trim()) url.searchParams.set(k, v.trim())
  }
  return url.toString()
}
