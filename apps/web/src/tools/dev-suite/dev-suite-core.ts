// Pure local Developer & Security Suite utilities

import { bytesToBase64, bytesToBase64Url, decodeBase64Text } from './encodings'
import { formatJsonText } from './json-text'
export { decodeBase32Text, encodeBase32 } from './encodings'

/** Split an identifier or phrase into words, keeping acronyms and accented letters together. */
export function splitWords(input: string): string[] {
  return input
    .replace(/['’]/g, '')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
}

const cap = (word: string) => word.replace(/^./u, char => char.toUpperCase())

function convertLine(line: string, mode: string): string {
  // Titles and sentences are prose: keep their punctuation instead of splitting on it.
  if ((mode === 'title-case' || mode === 'sentence-case') && /\S\s+\S/.test(line)) {
    const lower = line.replace(/_/g, ' ').toLowerCase()
    return mode === 'title-case'
      ? lower.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}]+)*/gu, cap)
      : lower.replace(/(^[\s"'‘“(\[]*|[.!?…]["'’”)\]]*\s+["'‘“(\[]*)(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
  }
  const lower = splitWords(line).map(w => w.toLowerCase())
  if (!lower.length) return ''
  switch (mode) {
    case 'camel-case': return lower[0] + lower.slice(1).map(cap).join('')
    case 'pascal-case': return lower.map(cap).join('')
    case 'snake-case': return lower.join('_')
    case 'kebab-case': return lower.join('-')
    case 'constant-case': return lower.join('_').toUpperCase()
    case 'dot-case': return lower.join('.')
    case 'path-case': return lower.join('/')
    case 'title-case': return lower.map(cap).join(' ')
    case 'sentence-case': return cap(lower.join(' '))
    default: return line
  }
}

/** Converts each line on its own, so a pasted list of names stays a list. */
export function convertCase(input: string, mode: string): string {
  if (mode === 'uppercase') return input.toUpperCase()
  if (mode === 'lowercase') return input.toLowerCase()
  return input.split(/\r\n?|\n/).map(line => convertLine(line, mode)).join('\n')
}

export function generateNanoId(size = 21): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-'
  const bytes = new Uint8Array(Math.max(4, Math.min(64, size)))
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => alphabet[b & 63]).join('')
}

export function buildSqlInClause(raw: string, quote = true): string {
  const items = raw.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean)
  if (!items.length) throw new Error('Enter at least one value. An empty IN () list is not valid SQL.')
  if (!quote) {
    const bad = items.find(v => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v))
    if (bad) throw new Error(`“${bad.slice(0, 40)}” is not a number. Turn quoting on for text values.`)
  }
  const formatted = items.map(v => quote ? `'${v.replace(/'/g, "''")}'` : v)
  return `IN (${formatted.join(', ')})`
}

/** One CSV row per line. Quoted cells are always text; bare numbers, TRUE/FALSE and NULL stay literal. */
export function buildSqlInsert(table: string, columnList: string, rows: string): string {
  const identifier = (name: string) => {
    if (!name) throw new Error('Enter a table name and at least one column name.')
    return /^[A-Za-z_]\w*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`
  }
  const columns = columnList.split(',').map(name => identifier(name.trim()))
  const values = rows.split(/\r\n?|\n/).map((line, index) => ({ line, number: index + 1 })).filter(({ line }) => line.trim()).map(({ line, number }) => {
    const cells: string[] = []
    let at = 0
    for (;;) {
      const cell = /^\s*(?:"((?:[^"]|"")*)"\s*|([^,]*))(?=,|$)/.exec(line.slice(at))
      if (!cell || (cell[1] === undefined && cell[2].startsWith('"'))) throw new Error(`Row ${number} has a quoted value that is not closed.`)
      const text = cell[1]?.replace(/""/g, '"') ?? cell[2].trim()
      cells.push(cell[1] === undefined && /^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?)$/i.test(text) ? /^[a-z]/i.test(text) ? text.toUpperCase() : text : `'${text.replace(/'/g, "''")}'`)
      at += cell[0].length
      if (line[at] !== ',') break
      at++
    }
    if (cells.length !== columns.length) throw new Error(`Row ${number} has ${cells.length} value${cells.length === 1 ? '' : 's'}, but there ${columns.length === 1 ? 'is 1 column' : `are ${columns.length} columns`}. Quote values that contain commas.`)
    return `  (${cells.join(', ')})`
  })
  if (!values.length) throw new Error('Enter at least one row of values.')
  return `INSERT INTO ${table.trim().split('.').map(identifier).join('.')} (${columns.join(', ')}) VALUES\n${values.join(',\n')};`
}

export function parseGitHubUrl(raw: string) {
  const text = raw.trim()
  const ssh = /^(?:ssh:\/\/)?git@github\.com[:/](.+)$/i.exec(text)
  let u: URL
  try { u = new URL(ssh ? `https://github.com/${ssh[1]}` : /^https?:\/\//i.test(text) ? text : `https://${text}`) }
  catch { throw new Error('Enter a GitHub URL such as https://github.com/owner/repo.') }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  if (host !== 'github.com' && host !== 'raw.githubusercontent.com') throw new Error('This is not a github.com URL.')
  const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return part } }
  const parts = u.pathname.split('/').filter(Boolean).map(decode)
  if (!parts.length) throw new Error('The URL does not name an owner or repository.')
  const rawFile = host === 'raw.githubusercontent.com'
  if (rawFile) parts.splice(2, 0, 'raw')
  if (rawFile && parts[3] === 'refs' && parts[4] === 'heads') parts.splice(3, 2)
  const lines = /^#L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$/.exec(u.hash)
  return {
    owner: parts[0] ?? '',
    repo: parts[1]?.replace(/\.git$/, '') ?? '',
    section: parts[2] ?? 'root',
    ref: parts[3] ?? '',
    path: parts.slice(4).join('/'),
    ...(lines ? { lines: lines[2] ? `${lines[1]}-${lines[2]}` : lines[1] } : {}),
  }
}

export function ipv4ToInt(ip: string): number {
  const text = ip.trim()
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(text)) throw new Error('Invalid IPv4 address.')
  const parts = text.split('.').map(Number)
  if (parts.some(p => p > 255)) throw new Error('Invalid IPv4 address.')
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
}

export function intToIpv4(ip: number) {
  return [24, 16, 8, 0].map(shift => (ip >>> shift) & 255).join('.')
}

export function ipRangeToCidrs(startAddress: string, endAddress: string): string[] {
  let current = ipv4ToInt(startAddress)
  const end = ipv4ToInt(endAddress)
  if (current > end) throw new Error('The start address must not be after the end address.')
  const blocks: string[] = []
  while (current <= end) {
    const alignedBits = current === 0 ? 32 : Math.min(32, Math.log2((current & -current) >>> 0))
    const remainingBits = Math.floor(Math.log2(end - current + 1))
    const bits = Math.min(alignedBits, remainingBits)
    blocks.push(`${intToIpv4(current)}/${32 - bits}`)
    current += 2 ** bits
  }
  return blocks
}

export function splitIpv4Subnet(source: string, targetPrefix: number): string[] {
  const match = /^(.*?)\/(\d{1,2})$/.exec(source.trim())
  if (!match) throw new Error('Enter an IPv4 network with a prefix, such as 192.168.1.0/24.')
  const ip = ipv4ToInt(match[1]), prefix = Number(match[2])
  if (prefix > 32 || !Number.isInteger(targetPrefix) || targetPrefix < prefix || targetPrefix > 32) throw new Error('The new prefix must be between the current prefix and 32.')
  const count = 2 ** (targetPrefix - prefix)
  if (count > 4096) throw new Error('That would create more than 4,096 subnets. Choose a shorter new prefix.')
  const networkSize = 2 ** (32 - prefix), blockSize = 2 ** (32 - targetPrefix)
  const network = Math.floor(ip / networkSize) * networkSize
  return Array.from({ length: count }, (_, index) => `${intToIpv4(network + index * blockSize)}/${targetPrefix}`)
}

function ipv6Groups(source: string): number[] {
  let ip = source.trim().replace(/^\[(.*)\]$/, '$1').replace(/%[^/]*$/, '')
  const dotted = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip)
  if (dotted) {
    const value = ipv4ToInt(dotted[2])
    ip = `${dotted[1]}${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`
  }
  const halves = ip.split('::')
  if (halves.length > 2) throw new Error('An IPv6 address can contain “::” only once.')
  const [left, right] = [halves[0], halves[1] ?? ''].map(half => half ? half.split(':') : [])
  if ([...left, ...right].some(group => !/^[\da-f]{1,4}$/i.test(group))) throw new Error('Invalid IPv6 address. Each group is 1 to 4 hexadecimal digits.')
  const missing = 8 - left.length - right.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) throw new Error('IPv6 must resolve to 8 groups.')
  return [...left, ...Array<string>(missing).fill('0'), ...right].map(group => parseInt(group, 16))
}

const expandGroups = (groups: number[]) => groups.map(g => g.toString(16).padStart(4, '0')).join(':')
export const expandIpv6 = (ip: string): string => expandGroups(ipv6Groups(ip))

/** RFC 5952 text form: lowercase, no leading zeros, the first longest zero run shortened. */
function compressGroups(groups: number[]): string {
  let best = 0, length = 1
  for (let i = 0; i < 8; i++) {
    let end = i
    while (end < 8 && groups[end] === 0) end++
    if (end - i > length) { best = i; length = end - i }
  }
  const text = groups.map(g => g.toString(16))
  return length < 2 ? text.join(':') : `${text.slice(0, best).join(':')}::${text.slice(best + length).join(':')}`
}

export function describeIpv6(source: string): [string, string][] {
  const match = /^([^/]+)(?:\/(\d{1,3}))?$/.exec(source.trim())
  if (!match) throw new Error('Enter an IPv6 address such as 2001:db8::1, with an optional prefix such as /64.')
  const groups = ipv6Groups(match[1])
  const value = groups.reduce((sum, group) => (sum << 16n) | BigInt(group), 0n)
  const toGroups = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - 16 * i)) & 0xffffn))
  const [first, second] = groups
  const type = value === 0n ? 'Unspecified' : value === 1n ? 'Loopback'
    : value >> 32n === 0xffffn ? `IPv4-mapped (${intToIpv4(Number(value & 0xffffffffn))})`
      : (first & 0xff00) === 0xff00 ? 'Multicast' : (first & 0xffc0) === 0xfe80 ? 'Link-local' : (first & 0xfe00) === 0xfc00 ? 'Unique local (private)'
        : first === 0x2001 && second === 0xdb8 ? 'Documentation' : (first & 0xe000) === 0x2000 ? 'Global unicast' : 'Reserved'
  const rows: [string, string][] = [['Compressed', compressGroups(groups)], ['Expanded', expandGroups(groups)], ['Type', type]]
  if (match[2] !== undefined) {
    const prefix = Number(match[2])
    if (prefix > 128) throw new Error('The IPv6 prefix must be between 0 and 128.')
    const size = 1n << BigInt(128 - prefix), start = value - value % size
    rows.push(['Network', `${compressGroups(toGroups(start))}/${prefix}`], ['First address', compressGroups(toGroups(start))],
      ['Last address', compressGroups(toGroups(start + size - 1n))], ['Addresses', size.toLocaleString('en-US')])
  }
  return rows
}

/** Convert between dotted IPv4 and its integer, hexadecimal or binary form. */
export function describeIpv4(source: string): string {
  const text = source.trim()
  const value = /^(?:\d+|0x[\da-f]{1,8}|0b[01]{1,32})$/i.test(text) ? Number(text) : ipv4ToInt(text)
  if (value > 0xffffffff) throw new Error('IPv4 numbers go up to 4294967295.')
  const binary = value.toString(2).padStart(32, '0')
  return `IPv4: ${intToIpv4(value)}\nDecimal: ${value}\nHex: 0x${value.toString(16).padStart(8, '0')}\nBinary: ${binary}\nIPv4-mapped IPv6: ::ffff:${intToIpv4(value)}`
}

export async function signJwtHs256(payloadJson: string, secret: string): Promise<string> {
  if (!secret) throw new Error('Enter a secret. HS256 cannot sign with an empty key.')
  const claims: unknown = JSON.parse(payloadJson)
  if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) throw new Error('A JWT payload must be a JSON object.')
  const enc = new TextEncoder()
  const header = bytesToBase64Url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  // Compact the text itself: parsing and re-serializing would round large integer claims.
  const payload = bytesToBase64Url(enc.encode(formatJsonText(payloadJson, 0)))
  const signingInput = `${header}.${payload}`
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(signingInput)))
  return `${signingInput}.${bytesToBase64Url(sig)}`
}

export async function generateRsaKeyPairPem(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const toPem = (bytes: Uint8Array, label: string) => {
    const b64 = bytesToBase64(bytes).match(/.{1,64}/g)?.join('\n') ?? ''
    return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----`
  }
  return { publicKey: toPem(spki, 'PUBLIC KEY'), privateKey: toPem(pkcs8, 'PRIVATE KEY') }
}

export async function generateSshRsaKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'],
  )
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  if (!jwk.e || !jwk.n) throw new Error('The browser could not export this RSA public key.')
  const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
  const pack = (bytes: Uint8Array, mpint = false) => {
    const padded = mpint && (bytes[0] & 0x80) !== 0 ? new Uint8Array([0, ...bytes]) : bytes
    const result = new Uint8Array(4 + padded.length)
    new DataView(result.buffer).setUint32(0, padded.length)
    result.set(padded, 4)
    return result
  }
  const fields = [pack(new TextEncoder().encode('ssh-rsa')), pack(decode(jwk.e), true), pack(decode(jwk.n), true)]
  const publicBytes = new Uint8Array(fields.reduce((sum, field) => sum + field.length, 0))
  let offset = 0
  fields.forEach(field => { publicBytes.set(field, offset); offset += field.length })
  const publicKey = `ssh-rsa ${bytesToBase64(publicBytes)}`
  const privateBytes = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const privateBase64 = bytesToBase64(privateBytes).match(/.{1,64}/g)?.join('\n') ?? ''
  return { publicKey, privateKey: `-----BEGIN PRIVATE KEY-----\n${privateBase64}\n-----END PRIVATE KEY-----` }
}

const TRACKERS = new Set([
  'fbclid', 'gclid', 'gclsrc', 'gbraid', 'wbraid', 'dclid', 'msclkid', 'yclid', 'twclid', 'ttclid', 'igshid', 'igsh', 'li_fat_id',
  'mc_cid', 'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', 'vero_id', 'oly_enc_id', 'oly_anon_id',
])

/** Remove tracking parameters and leave every other character of the URL as it was. */
export function cleanUtmUrl(raw: string): string {
  const text = raw.trim()
  try { new URL(text) } catch { throw new Error('Enter a full URL, including https://.') }
  const match = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/s.exec(text)!
  if (match[2] === undefined) return text
  const kept = match[2].split('&').filter(part => {
    const name = part.split('=', 1)[0].toLowerCase()
    return part && !name.startsWith('utm_') && !TRACKERS.has(name)
  })
  return match[1] + (kept.length ? `?${kept.join('&')}` : '') + (match[3] ?? '')
}

export function describeUrl(raw: string): string {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('Enter a full URL, including its scheme such as https://.') }
  return JSON.stringify({
    href: u.href, protocol: u.protocol, ...(u.username ? { username: u.username, password: u.password } : {}),
    host: u.hostname, port: u.port || null, origin: u.origin, pathname: u.pathname,
    // A list, because a query may repeat a name.
    params: [...u.searchParams], hash: u.hash,
  }, null, 2)
}

export function decodeUrl(text: string, plusIsSpace = false): string {
  try { return decodeURIComponent(plusIsSpace ? text.replace(/\+/g, ' ') : text) }
  catch { throw new Error('This text has a % that is not followed by a valid UTF-8 escape such as %20.') }
}

/** Read a Unix time (seconds, ms, µs or ns by magnitude) or a date, and show both forms. */
export function describeTimestamp(source: string): string {
  const text = source.trim()
  if (!text) throw new Error('Enter Unix seconds, milliseconds, or a date such as 2026-01-31T12:00:00Z.')
  let ms: number, unit = ''
  if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) {
    const n = Number(text), size = Math.abs(n)
    ;[ms, unit] = size < 1e11 ? [n * 1000, 'seconds'] : size < 1e14 ? [n, 'milliseconds'] : size < 1e17 ? [n / 1e3, 'microseconds'] : [n / 1e6, 'nanoseconds']
  } else ms = Date.parse(text)
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) throw new Error('This is not a Unix timestamp or a date this browser can read.')
  return `${unit ? `Read as: ${unit}\n` : ''}ISO 8601 (UTC): ${date.toISOString()}\nLocal time: ${date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })}\nUnix seconds: ${Math.floor(date.getTime() / 1000)}\nUnix milliseconds: ${date.getTime()}`
}

/** Decode header and payload without verifying the signature. Number literals are shown exactly as signed. */
export function inspectJwt(source: string, now = Date.now()): { json: string; notes: string[] } {
  const parts = source.trim().replace(/^(?:authorization:\s*)?bearer\s+/i, '').split('.')
  if (parts.length === 5) throw new Error('This is an encrypted token (JWE). Its payload cannot be read without the key.')
  if (parts.length !== 3) throw new Error('Invalid JWT structure (expected header.payload.signature).')
  const read = (part: string, name: string) => {
    try { return formatJsonText(decodeBase64Text(part)) } catch { throw new Error(`The ${name} is not Base64url-encoded JSON.`) }
  }
  const header = read(parts[0], 'header'), payload = read(parts[1], 'payload')
  const claims = JSON.parse(payload) as Record<string, unknown> | null
  const notes: string[] = []
  for (const [claim, label] of [['iat', 'Issued'], ['nbf', 'Not valid before'], ['exp', 'Expires']]) {
    const value = claims?.[claim]
    if (typeof value !== 'number' || Number.isNaN(new Date(value * 1000).getTime())) continue
    notes.push(`${label}: ${new Date(value * 1000).toISOString()}${claim === 'exp' && value * 1000 <= now ? ' (expired)' : claim === 'nbf' && value * 1000 > now ? ' (not valid yet)' : ''}`)
  }
  if (/^none$/i.test(String((JSON.parse(header) as Record<string, unknown> | null)?.alg))) notes.push('This token is unsigned (alg: none).')
  const indent = (text: string) => text.replace(/\n/g, '\n  ')
  return { json: `{\n  "header": ${indent(header)},\n  "payload": ${indent(payload)}\n}`, notes }
}

export const REGEX_PATTERNS: [string, string, string][] = [
  ['Email', '^[\\w.%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}$', 'Common email addresses, including plus tags'],
  ['URL (HTTP/S)', 'https?:\\/\\/[^\\s/$.?#].[^\\s]*', 'Matches http:// or https:// URLs'],
  ['IPv4 Address', '^(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?:\\.(?!$)|$)){4}$', 'Dotted quad IPv4, each part 0–255'],
  ['Hex Color', '^#(?:[0-9a-fA-F]{3}){1,2}$', '3- or 6-digit hex color'],
  ['ISO Date', '^\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])$', 'YYYY-MM-DD (does not check month lengths)'],
  ['UUID v4', '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$', 'Version 4 UUID'],
  ['SemVer', '^v?(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$', 'Semantic version tag with optional prerelease and build'],
  ['Slug', '^[a-z0-9]+(?:-[a-z0-9]+)*$', 'URL-friendly kebab slug'],
]

export const GIT_COMMANDS: [string, string][] = [
  ['git status -sb', 'Compact branch and modified files overview'],
  ['git switch -c feat/my-branch', 'Create and switch to a new branch'],
  ['git commit --amend --no-edit', 'Add staged changes to the previous commit'],
  ['git stash push -u -m "wip"', 'Stash tracked and untracked changes with a message'],
  ['git reset --soft HEAD~1', 'Undo last commit while keeping changes staged'],
  ['git rebase -i HEAD~3', 'Interactively squash or edit the last 3 commits'],
  ['git log --oneline --graph -n 15', 'Visual commit graph of recent history'],
  ['git cherry-pick <hash>', 'Apply a specific commit onto current branch'],
]

export const HTTP_HEADERS: [string, string][] = [
  ['Authorization', 'Credentials for authenticating a client (e.g. Bearer token).'],
  ['Cache-Control', 'Directives for browser and CDN caching behavior.'],
  ['Content-Security-Policy', 'Restricts allowed script, style, and media origins.'],
  ['Content-Type', 'Media type of the request or response body.'],
  ['ETag', 'Identifier for a specific version of a resource for conditional requests.'],
  ['Strict-Transport-Security', 'Enforces HTTPS connections for the domain (HSTS).'],
  ['X-Content-Type-Options', 'Set to nosniff to prevent MIME-type sniffing.'],
]
