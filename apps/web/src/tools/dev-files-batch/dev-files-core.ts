// Pure local Files & Developer utilities
import { convertCurlToFetch } from '../dev-suite/curl-converter'
import { losslessNumber, losslessText, parseJsonLossless } from '../dev-suite/json-text'
import { compactSql, prettySql, type SqlEscapes } from '../dev-suite/sql'
export { explainCron, nextCronRuns } from './cron'

export const MIME_TABLE: [string, string, string][] = [
  ['pdf', 'application/pdf', 'PDF Document'],
  ['png', 'image/png', 'PNG Image'],
  ['jpg', 'image/jpeg', 'JPEG Image'],
  ['jpeg', 'image/jpeg', 'JPEG Image'],
  ['webp', 'image/webp', 'WebP Image'],
  ['avif', 'image/avif', 'AVIF Image'],
  ['gif', 'image/gif', 'GIF Image'],
  ['svg', 'image/svg+xml', 'SVG Vector Image'],
  ['ico', 'image/x-icon', 'Favicon Icon'],
  ['json', 'application/json', 'JSON Data'],
  ['csv', 'text/csv', 'CSV Spreadsheet'],
  ['tsv', 'text/tab-separated-values', 'TSV Table'],
  ['xml', 'application/xml', 'XML Document'],
  ['yaml', 'application/yaml', 'YAML Config'],
  ['txt', 'text/plain', 'Plain Text'],
  ['md', 'text/markdown', 'Markdown Document'],
  ['html', 'text/html', 'HTML Page'],
  ['css', 'text/css', 'CSS Stylesheet'],
  ['js', 'text/javascript', 'JavaScript'],
  ['ts', 'text/typescript', 'TypeScript'],
  ['wasm', 'application/wasm', 'WebAssembly Binary'],
  ['zip', 'application/zip', 'ZIP Archive'],
  ['gz', 'application/gzip', 'GZIP Archive'],
  ['tar', 'application/x-tar', 'TAR Archive'],
  ['7z', 'application/x-7z-compressed', '7-Zip Archive'],
  ['mp3', 'audio/mpeg', 'MP3 Audio'],
  ['wav', 'audio/wav', 'WAV Audio'],
  ['ogg', 'audio/ogg', 'OGG Audio'],
  ['flac', 'audio/flac', 'FLAC Audio'],
  ['mp4', 'video/mp4', 'MP4 Video'],
  ['webm', 'video/webm', 'WebM Video'],
  ['woff2', 'font/woff2', 'WOFF2 Font'],
  ['ttf', 'font/ttf', 'TrueType Font'],
  ['sqlite', 'application/vnd.sqlite3', 'SQLite Database'],
  ['doc', 'application/msword', 'Word 97–2003 Document'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word Document'],
  ['xls', 'application/vnd.ms-excel', 'Excel 97–2003 Workbook'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel Workbook'],
  ['ppt', 'application/vnd.ms-powerpoint', 'PowerPoint 97–2003 Presentation'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint Presentation'],
  ['odt', 'application/vnd.oasis.opendocument.text', 'OpenDocument Text'],
  ['epub', 'application/epub+zip', 'EPUB Book'],
  ['rtf', 'application/rtf', 'Rich Text Document'],
  ['bmp', 'image/bmp', 'Bitmap Image'],
  ['tiff', 'image/tiff', 'TIFF Image'],
  ['heic', 'image/heic', 'HEIC Image'],
  ['mov', 'video/quicktime', 'QuickTime Video'],
  ['avi', 'video/x-msvideo', 'AVI Video'],
  ['mkv', 'video/matroska', 'Matroska Video'],
  ['m4a', 'audio/mp4', 'MPEG-4 Audio'],
  ['aac', 'audio/aac', 'AAC Audio'],
  ['opus', 'audio/ogg', 'Opus Audio'],
  ['woff', 'font/woff', 'WOFF Font'],
  ['otf', 'font/otf', 'OpenType Font'],
  ['rar', 'application/vnd.rar', 'RAR Archive'],
  ['bz2', 'application/x-bzip2', 'BZIP2 Archive'],
  ['xhtml', 'application/xhtml+xml', 'XHTML Page'],
  ['mjs', 'text/javascript', 'JavaScript Module'],
  ['jsonld', 'application/ld+json', 'JSON-LD Data'],
  ['webmanifest', 'application/manifest+json', 'Web App Manifest'],
  ['ics', 'text/calendar', 'iCalendar Event'],
  ['vcf', 'text/vcard', 'vCard Contact'],
  ['bin', 'application/octet-stream', 'Unknown Binary Data'],
]

type Detected = { type: string; mime: string; ext: string }
const kind = (type: string, mime: string, ext: string): Detected => ({ type, mime, ext })

/** Identify a file from its leading bytes. Pass at least the first 4 KiB. */
export function detectMagicBytes(bytes: Uint8Array): Detected {
  if (!bytes.length) return kind('Empty file', 'application/x-empty', '—')
  const at = (offset: number, ...expected: (number | string)[]) => {
    let position = offset
    return expected.every(part => typeof part === 'number' ? bytes[position++] === part : Array.from(part).every(char => bytes[position++] === char.charCodeAt(0)))
  }
  if (at(0, '%PDF')) return kind('PDF Document', 'application/pdf', 'pdf')
  if (at(0, 0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a)) return kind('PNG Image', 'image/png', 'png')
  if (at(0, 0xff, 0xd8, 0xff)) return kind('JPEG Image', 'image/jpeg', 'jpg')
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return kind('GIF Image', 'image/gif', 'gif')
  if (at(0, 'RIFF')) {
    if (at(8, 'WEBP')) return kind('WebP Image', 'image/webp', 'webp')
    if (at(8, 'WAVE')) return kind('WAV Audio', 'audio/wav', 'wav')
    if (at(8, 'AVI ')) return kind('AVI Video', 'video/x-msvideo', 'avi')
  }
  if (at(4, 'ftyp')) {
    const brand = String.fromCharCode(...bytes.slice(8, 12))
    if (/^avi[fs]$/.test(brand)) return kind('AVIF Image', 'image/avif', 'avif')
    if (/^(?:hei[cxms]|hev[cxms]|mif1|msf1)$/.test(brand)) return kind('HEIC / HEIF Image', 'image/heic', 'heic')
    if (brand === 'qt  ') return kind('QuickTime Video', 'video/quicktime', 'mov')
    if (/^M4[AB] $/.test(brand)) return kind('MPEG-4 Audio', 'audio/mp4', 'm4a')
    return kind('MP4 Video', 'video/mp4', 'mp4')
  }
  if (at(0, 'PK', 3, 4) || at(0, 'PK', 5, 6)) {
    // Office, EPUB and Java files are ZIPs; their entry names give them away.
    const names = new TextDecoder('latin1').decode(bytes)
    if (names.includes('application/epub+zip')) return kind('EPUB Book', 'application/epub+zip', 'epub')
    if (names.includes('application/vnd.oasis.opendocument.text')) return kind('OpenDocument Text', 'application/vnd.oasis.opendocument.text', 'odt')
    const office = names.includes('[Content_Types].xml') || names.includes('_rels/.rels')
    if (office && names.includes('word/')) return kind('Word Document (ZIP-based)', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx')
    if (office && names.includes('xl/')) return kind('Excel Workbook (ZIP-based)', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx')
    if (office && names.includes('ppt/')) return kind('PowerPoint Presentation (ZIP-based)', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx')
    return kind(office ? 'Office Document (ZIP-based)' : 'ZIP Archive', 'application/zip', 'zip')
  }
  if (at(0, 0x1f, 0x8b)) return kind('GZIP Archive', 'application/gzip', 'gz')
  if (at(0, 'BZh')) return kind('BZIP2 Archive', 'application/x-bzip2', 'bz2')
  if (at(0, '7z', 0xbc, 0xaf, 0x27, 0x1c)) return kind('7-Zip Archive', 'application/x-7z-compressed', '7z')
  if (at(0, 'Rar!', 0x1a, 0x07)) return kind('RAR Archive', 'application/vnd.rar', 'rar')
  if (at(257, 'ustar')) return kind('TAR Archive', 'application/x-tar', 'tar')
  if (at(0, 0, 'asm')) return kind('WebAssembly Binary', 'application/wasm', 'wasm')
  if (at(0, 'SQLite format 3', 0)) return kind('SQLite 3 Database', 'application/vnd.sqlite3', 'sqlite')
  if (at(0, 'fLaC')) return kind('FLAC Audio', 'audio/flac', 'flac')
  if (at(0, 'OggS')) return kind('OGG Audio / Video', 'audio/ogg', 'ogg')
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) {
    return new TextDecoder('latin1').decode(bytes.slice(0, 64)).includes('webm') ? kind('WebM Video', 'video/webm', 'webm') : kind('Matroska Video', 'video/matroska', 'mkv')
  }
  if (at(0, 'ID3')) return kind('MP3 Audio', 'audio/mpeg', 'mp3')
  if (at(0, 0xff) && (bytes[1] & 0xf6) === 0xf0) return kind('AAC Audio', 'audio/aac', 'aac')
  if (at(0, 0xff) && (bytes[1] & 0xe6) === 0xe2) return kind('MP3 Audio', 'audio/mpeg', 'mp3')
  if (at(0, 'wOF2')) return kind('WOFF2 Font', 'font/woff2', 'woff2')
  if (at(0, 'wOFF')) return kind('WOFF Font', 'font/woff', 'woff')
  if (at(0, 'OTTO')) return kind('OpenType Font', 'font/otf', 'otf')
  if (at(0, 0, 1, 0, 0) && bytes[4] === 0) return kind('TrueType Font', 'font/ttf', 'ttf')
  if (at(0, 0, 0, 1, 0)) return kind('Favicon Icon', 'image/x-icon', 'ico')
  if (at(0, 'II', 0x2a, 0) || at(0, 'MM', 0, 0x2a)) return kind('TIFF Image', 'image/tiff', 'tiff')
  if (at(0, 'BM') && at(6, 0, 0, 0, 0)) return kind('Bitmap Image', 'image/bmp', 'bmp')
  if (at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return kind('Legacy Office Document (OLE)', 'application/x-ole-storage', 'doc')
  if (at(0, 0x7f, 'ELF')) return kind('ELF Executable', 'application/x-elf', 'elf')
  if (at(0, 'MZ')) return kind('Windows Executable', 'application/vnd.microsoft.portable-executable', 'exe')
  if (at(0, '{\\rtf')) return kind('Rich Text Document', 'application/rtf', 'rtf')

  if (at(0, 0xff, 0xfe) || at(0, 0xfe, 0xff)) return kind('Plain Text (UTF-16)', 'text/plain', 'txt')
  let text: string
  // `stream` tolerates a character cut off at the end of the sample.
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }).trimStart() }
  catch { return kind('Unknown Binary', 'application/octet-stream', 'bin') }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(text)) return kind('Unknown Binary', 'application/octet-stream', 'bin')
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[^]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(text)) return kind('SVG Vector Image', 'image/svg+xml', 'svg')
  if (/^(?:<!--[^]*?-->\s*)*<(?:!DOCTYPE html|html)[\s>]/i.test(text)) return kind('HTML Page', 'text/html', 'html')
  if (text.startsWith('<?xml')) return kind('XML Document', 'application/xml', 'xml')
  if (/^\{\s*(?:"|\}|$)/.test(text) || /^\[\s*(?:["{[\]]|-?\d|true\b|false\b|null\b|$)/.test(text)) return kind('JSON / Text Data', 'application/json', 'json')
  // eslint-disable-next-line no-control-regex
  return kind(/^[\x00-\x7f]*$/.test(text) ? 'Plain Text (ASCII/UTF-8)' : 'Plain Text (UTF-8)', 'text/plain', 'txt')
}

export function formatHexDump(bytes: Uint8Array, maxBytes = 1024, baseOffset = 0): string {
  const slice = bytes.slice(0, maxBytes)
  const lines: string[] = []
  for (let i = 0; i < slice.length; i += 16) {
    const row = slice.slice(i, i + 16)
    const offset = (baseOffset + i).toString(16).padStart(8, '0')
    const hex = Array.from(row, b => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ')
    const ascii = Array.from(row, b => (b >= 32 && b <= 126) ? String.fromCharCode(b) : '.').join('')
    lines.push(`${offset}  ${hex}  |${ascii}|`)
  }
  return lines.join('\n')
}

/** Accept octal (755, 4755) or symbolic (rwxr-xr-x, -rwsr-xr-x) and return both forms. */
export function chmodToSymbolic(mode: string): { octal: string; symbolic: string; command: string } {
  const text = mode.trim()
  let special = 0
  let digits: number[]
  if (/^[0-7]{3,4}$/.test(text)) {
    const all = Array.from(text, Number)
    special = all.length === 4 ? all.shift()! : 0
    digits = all
  } else {
    const match = /^[-dlbcps]?((?:[r-][w-][xsS-]){2}[r-][w-][xtT-])[.+@]?$/.exec(text)
    if (!match) throw new Error('Enter an octal mode such as 755 or 4755, or a symbolic mode such as rwxr-xr-x.')
    digits = [0, 1, 2].map(group => {
      const [read, write, execute] = match[1].slice(group * 3, group * 3 + 3)
      if (/[stST]/.test(execute)) special |= 4 >> group
      return (read === 'r' ? 4 : 0) + (write === 'w' ? 2 : 0) + (/[xst]/.test(execute) ? 1 : 0)
    })
  }
  const symbolic = digits.map((digit, group) => {
    const set = special & (4 >> group), letter = group === 2 ? 't' : 's'
    return (digit & 4 ? 'r' : '-') + (digit & 2 ? 'w' : '-') + (set ? digit & 1 ? letter : letter.toUpperCase() : digit & 1 ? 'x' : '-')
  }).join('')
  const octal = (special ? String(special) : '') + digits.join('')
  return { octal, symbolic: '-' + symbolic, command: `chmod ${octal} <file>` }
}

export const HTTP_STATUSES: [number, string, string][] = [
  [100, 'Continue', 'Initial part of request received; client may continue.'],
  [101, 'Switching Protocols', 'Server is switching protocols as requested (e.g. WebSockets).'],
  [102, 'Processing', 'WebDAV: the request is accepted but not complete yet.'],
  [103, 'Early Hints', 'Preload hints sent before the final response.'],
  [200, 'OK', 'Request succeeded.'],
  [201, 'Created', 'Request succeeded and created a new resource.'],
  [202, 'Accepted', 'Request accepted for asynchronous processing.'],
  [203, 'Non-Authoritative Information', 'A proxy changed the origin server response.'],
  [204, 'No Content', 'Request succeeded with no response body.'],
  [205, 'Reset Content', 'Request succeeded; the client should reset its form or view.'],
  [206, 'Partial Content', 'Delivering only part of the resource due to a Range header.'],
  [207, 'Multi-Status', 'WebDAV: separate status codes for several operations.'],
  [208, 'Already Reported', 'WebDAV: members were already listed earlier in the response.'],
  [226, 'IM Used', 'The response is the result of instance manipulations (delta encoding).'],
  [300, 'Multiple Choices', 'Several representations are available.'],
  [301, 'Moved Permanently', 'Resource permanently moved to a new URL.'],
  [302, 'Found', 'Resource temporarily located at a different URL.'],
  [303, 'See Other', 'Fetch the result from another URL with GET.'],
  [304, 'Not Modified', 'Cached version is still valid.'],
  [307, 'Temporary Redirect', 'Temporary redirect preserving HTTP method.'],
  [308, 'Permanent Redirect', 'Permanent redirect preserving HTTP method.'],
  [400, 'Bad Request', 'Malformed syntax or invalid request parameters.'],
  [401, 'Unauthorized', 'Authentication is required and missing or invalid.'],
  [402, 'Payment Required', 'Reserved; some APIs use it for billing limits.'],
  [403, 'Forbidden', 'The server understood the request but refuses to allow it.'],
  [404, 'Not Found', 'The requested resource does not exist.'],
  [405, 'Method Not Allowed', 'HTTP method not supported for this endpoint.'],
  [406, 'Not Acceptable', 'No representation matches the Accept headers.'],
  [407, 'Proxy Authentication Required', 'Authenticate with the proxy first.'],
  [408, 'Request Timeout', 'The client took too long to send the request.'],
  [409, 'Conflict', 'Request conflicts with current resource state.'],
  [410, 'Gone', 'The resource was removed permanently.'],
  [411, 'Length Required', 'A Content-Length header is required.'],
  [412, 'Precondition Failed', 'An If-Match or similar condition was not met.'],
  [413, 'Content Too Large', 'Request body exceeds server limits (formerly Payload Too Large).'],
  [414, 'URI Too Long', 'The request URL is longer than the server accepts.'],
  [415, 'Unsupported Media Type', 'The request body format is not supported.'],
  [416, 'Range Not Satisfiable', 'The requested byte range is outside the resource.'],
  [417, 'Expectation Failed', 'The Expect header could not be met.'],
  [418, "I'm a teapot", 'RFC 2324 Easter egg status code.'],
  [421, 'Misdirected Request', 'The connection cannot answer for this host.'],
  [422, 'Unprocessable Content', 'Request syntax is valid but semantic validation failed.'],
  [423, 'Locked', 'WebDAV: the resource is locked.'],
  [424, 'Failed Dependency', 'WebDAV: an earlier operation it depends on failed.'],
  [425, 'Too Early', 'The server will not risk processing replayed early data.'],
  [426, 'Upgrade Required', 'Switch to the protocol named in the Upgrade header.'],
  [428, 'Precondition Required', 'The request must be conditional.'],
  [429, 'Too Many Requests', 'Rate limit exceeded.'],
  [431, 'Request Header Fields Too Large', 'The headers are too large to process.'],
  [451, 'Unavailable For Legal Reasons', 'Blocked because of a legal demand.'],
  [500, 'Internal Server Error', 'Unexpected server-side failure.'],
  [501, 'Not Implemented', 'The server does not support this method.'],
  [502, 'Bad Gateway', 'Invalid response from an upstream server.'],
  [503, 'Service Unavailable', 'Server temporarily overloaded or under maintenance.'],
  [504, 'Gateway Timeout', 'Upstream server did not respond in time.'],
  [505, 'HTTP Version Not Supported', 'The HTTP version is not supported.'],
  [506, 'Variant Also Negotiates', 'Content negotiation is misconfigured.'],
  [507, 'Insufficient Storage', 'WebDAV: no room to complete the request.'],
  [508, 'Loop Detected', 'WebDAV: an infinite loop was found.'],
  [511, 'Network Authentication Required', 'Sign in to the network, such as a captive portal.'],
]

export function calcCidr(input: string) {
  const m = input.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/)
  if (!m) throw new Error('Enter a valid IPv4 CIDR like 192.168.1.0/24')
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
  const prefix = Number(m[5])
  if (octets.some(o => o > 255) || prefix > 32) throw new Error('Octets must be 0–255 and prefix 0–32.')
  const ip = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  const network = (ip & mask) >>> 0
  const broadcast = (network | (~mask >>> 0)) >>> 0
  const total = Math.pow(2, 32 - prefix)
  const usable = prefix >= 31 ? total : Math.max(0, total - 2)
  const toIp = (n: number) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`
  return {
    network: toIp(network),
    // RFC 3021: /31 links and /32 hosts have no broadcast address.
    broadcast: prefix >= 31 ? `None (/${prefix})` : toIp(broadcast),
    mask: toIp(mask),
    wildcard: toIp((~mask) >>> 0),
    firstHost: prefix >= 31 ? toIp(network) : toIp((network + 1) >>> 0),
    lastHost: prefix >= 31 ? toIp(broadcast) : toIp((broadcast - 1) >>> 0),
    usable,
  }
}

type Filter = { path: (string | number)[]; op?: string; literal?: unknown }
type Step = { deep: boolean; pick: ({ key: string | number } | { slice: (number | undefined)[] } | { all: true } | { filter: Filter })[] }

function parseJsonPath(path: string): Step[] {
  let rest = path.trim().replace(/^\$/, '')
  if (rest && !/^[.[]/.test(rest)) rest = '.' + rest
  const steps: Step[] = []
  const bad = () => new Error(`This path is not supported from “${rest.slice(0, 30)}”.`)
  const quoted = /^(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/
  while (rest) {
    const deep = rest.startsWith('..')
    if (deep) rest = rest.slice(2); else if (rest[0] === '.') rest = rest.slice(1)
    if (rest[0] !== '[') {
      const name = /^(?:\*|[^.[\]\s*'"]+)/.exec(rest)?.[0]
      if (!name) throw bad()
      steps.push({ deep, pick: [name === '*' ? { all: true } : { key: name }] })
      rest = rest.slice(name.length)
      continue
    }
    const filter = /^\[\?\(?\s*@((?:\.[\w$-]+|\[\d+\]|\['[^']*'\])*)\s*(?:(==|!=|>=|<=|>|<)\s*('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?|true|false|null))?\s*\)?\]/.exec(rest)
    if (filter) {
      const keys = [...filter[1].matchAll(/\.([\w$-]+)|\[(\d+)\]|\['([^']*)'\]/g)].map(m => m[2] !== undefined ? Number(m[2]) : m[1] ?? m[3])
      const literal = filter[3] === undefined ? undefined : /^['"]/.test(filter[3]) ? filter[3].slice(1, -1) : JSON.parse(filter[3])
      steps.push({ deep, pick: [{ filter: { path: keys, op: filter[2], literal } }] })
      rest = rest.slice(filter[0].length)
      continue
    }
    rest = rest.slice(1)
    const pick: Step['pick'] = []
    for (;;) {
      rest = rest.trimStart()
      const text = quoted.exec(rest), slice = /^(-?\d+)?\s*:\s*(-?\d+)?(?:\s*:\s*(-?\d+)?)?/.exec(rest), index = /^-?\d+/.exec(rest)
      const match = text ?? slice ?? index
      if (rest[0] === '*') { pick.push({ all: true }); rest = rest.slice(1) }
      else if (!match) throw bad()
      else {
        pick.push(text ? { key: (text[1] ?? text[2]).replace(/\\(.)/g, '$1') } : slice ? { slice: [1, 2, 3].map(i => slice[i] === undefined ? undefined : Number(slice[i])) } : { key: Number(index![0]) })
        rest = rest.slice(match[0].length)
      }
      rest = rest.trimStart()
      if (rest[0] === ',') { rest = rest.slice(1); continue }
      if (rest[0] !== ']') throw bad()
      rest = rest.slice(1); break
    }
    steps.push({ deep, pick })
  }
  return steps
}

function child(value: unknown, key: string | number): unknown[] {
  if (Array.isArray(value)) {
    const index = Number(key)
    const at = index < 0 ? value.length + index : index
    return Number.isInteger(at) && at >= 0 && at < value.length ? [value[at]] : []
  }
  return value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? [(value as Record<string, unknown>)[key]] : []
}

const children = (value: unknown): unknown[] => value !== null && typeof value === 'object' ? Object.values(value) : []

function matches(value: unknown, { path, op, literal }: Filter): boolean {
  const found = path.reduce<unknown[]>((list, key) => list.flatMap(item => child(item, key)), [value])
  if (!op) return found.length > 0
  if (!found.length) return op === '!='
  const left = losslessNumber(found[0])
  if (op === '==') return left === literal
  if (op === '!=') return left !== literal
  if (typeof left !== typeof literal || (typeof left !== 'number' && typeof left !== 'string')) return false
  const a = left as number, b = literal as number
  return op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b : a <= b
}

/** A direct path returns its value (or undefined); wildcards, slices, filters and `..` return a list. */
export function queryJsonPath(obj: unknown, path: string): unknown {
  const steps = parseJsonPath(path)
  let current: unknown[] = [obj]
  for (const { deep, pick } of steps) {
    if (deep) {
      const all: unknown[] = []
      const walk = (value: unknown) => { all.push(value); children(value).forEach(walk) }
      current.forEach(walk)
      current = all
    }
    const next: unknown[] = []
    for (const value of current) for (const selector of pick) {
      if ('key' in selector) { for (const found of child(value, selector.key)) next.push(found) }
      else if ('all' in selector) { for (const found of children(value)) next.push(found) }
      else if ('filter' in selector) { for (const item of children(value)) if (matches(item, selector.filter)) next.push(item) }
      else if (Array.isArray(value)) {
        const [start, end, step = 1] = selector.slice
        if (step === 0) continue
        const bound = (n: number) => n < 0 ? value.length + n : n
        if (step > 0) for (let i = Math.max(0, bound(start ?? 0)); i < Math.min(value.length, bound(end ?? value.length)); i += step) next.push(value[i])
        else for (let i = Math.min(value.length - 1, bound(start ?? value.length - 1)); i > (end === undefined ? -1 : Math.max(-1, bound(end))); i += step) next.push(value[i])
      }
    }
    current = next
  }
  const single = steps.every(step => !step.deep && step.pick.length === 1 && 'key' in step.pick[0])
  return single ? current[0] : current
}

export function formatSql(sql: string, minify = false, escapes: SqlEscapes = 'auto'): string {
  return minify ? compactSql(sql, escapes) : prettySql(sql, escapes)
}

/** Indent XML. Elements that contain text keep their content exactly, because that whitespace is data. */
export function formatXml(source: string): string {
  const tokens = source.match(/<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<\?[^]*?\?>|<!DOCTYPE(?:[^[>"']|"[^"]*"|'[^']*'|\[(?:[^\]"']|"[^"]*"|'[^']*')*\])*>|<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g) ?? []
  const isOpen = (token: string) => /^<[^!?/]/.test(token) && !token.endsWith('/>')
  // Pair tags first, marking elements whose direct content includes text.
  const close = new Map<number, number>(), verbatim = new Set<number>(), stack: number[] = []
  tokens.forEach((token, index) => {
    if (isOpen(token)) { stack.push(index); if (/\sxml:space\s*=\s*["']preserve/.test(token)) verbatim.add(index) }
    else if (/^<\//.test(token)) close.set(stack.pop()!, index)
    else if (stack.length && (token.startsWith('<![CDATA[') || (token[0] !== '<' && token.trim()))) verbatim.add(stack[stack.length - 1])
  })
  const lines: string[] = []
  let depth = 0
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token.trim()) continue
    const end = close.get(i)
    if (token.startsWith('</')) { depth--; lines.push('  '.repeat(depth) + token) }
    else if (end !== undefined && (verbatim.has(i) || end === i + 1)) { lines.push('  '.repeat(depth) + tokens.slice(i, end + 1).join('')); i = end }
    else { lines.push('  '.repeat(depth) + token.trim()); if (end !== undefined) depth++ }
  }
  return lines.join('\n')
}

export function encodeHtmlEntities(text: string): string {
  return text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch))
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—', euro: '€', pound: '£' }
let entityReader: HTMLTextAreaElement | undefined

function namedEntity(name: string): string | undefined {
  if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name]
  if (typeof document === 'undefined') return undefined
  // A textarea never builds elements or runs markup; it only resolves the one named reference.
  entityReader ??= document.createElement('textarea')
  entityReader.innerHTML = `&${name};`
  return entityReader.value === `&${name};` ? undefined : entityReader.value
}

/** Decode exactly one layer: `&amp;lt;` becomes `&lt;`, not `<`. Unknown names are left alone. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#[xX]([\da-fA-F]+)|([a-zA-Z][a-zA-Z\d]*));/g, (original, decimal?: string, hex?: string, name?: string) => {
    if (name) return namedEntity(name) ?? original
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex!, 16)
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })
}

export function curlToFetch(curl: string): string {
  return convertCurlToFetch(curl)
}

const ENV_ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', $: '$' }

/** Parse dotenv text: `export`, inline comments, quoted and multi-line values. */
export function envToJson(envText: string): Record<string, string> {
  const entries: [string, string][] = []
  const lines = envText.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(), number = i + 1
    if (!line || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([\w.-]+)\s*=\s*([^]*)$/.exec(line)
    if (!match) throw new Error(`Line ${number} is not in the form NAME=value.`)
    let value = match[2]
    const quote = value[0]
    if (quote === '"' || quote === "'" || quote === '`') {
      const body = quote === '"' ? '((?:[^"\\\\]|\\\\[^])*)' : `([^${quote}]*)`
      const closed = new RegExp(`^${quote}${body}${quote}`), pattern = new RegExp(`${closed.source}\\s*(?:#.*)?$`)
      let block = lines[i].slice(lines[i].indexOf('=') + 1).trimStart()
      while (!closed.test(block) && i + 1 < lines.length) block += '\n' + lines[++i]
      const quoted = pattern.exec(block)
      if (!quoted) throw new Error(`The quoted value starting on line ${number} is not closed correctly.`)
      value = quote === '"' ? quoted[1].replace(/\\([^])/g, (whole, char: string) => ENV_ESCAPES[char] ?? whole) : quoted[1]
    } else value = value.replace(/(?:^|\s)#.*$/, '').trim()
    entries.push([match[1], value])
  }
  return Object.fromEntries(entries)
}

export function jsonToEnv(jsonText: string): string {
  const parsed = parseJsonLossless(jsonText)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Enter a JSON object such as {"NAME": "value"}.')
  return Object.entries(parsed).map(([key, value]) => {
    if (!/^[\w.-]+$/.test(key)) throw new Error(`“${key}” cannot be used as an environment variable name.`)
    if (value !== null && typeof value === 'object') throw new Error(`“${key}” holds a nested value. Environment variables are flat text.`)
    const text = value === null ? '' : losslessText(value)
    if (/^[\w./:@%+,=-]*$/.test(text)) return `${key}=${text}`
    if (!/['\r\n]/.test(text)) return `${key}='${text}'`
    return `${key}="${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`
  }).join('\n')
}

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*))*))?(?:\+([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?$/

export function parseSemver(source: string) {
  const match = SEMVER.exec(source.trim())
  if (!match) throw new Error(`Invalid SemVer: ${source.trim() || 'enter a version such as 1.4.2'}`)
  return { major: BigInt(match[1]), minor: BigInt(match[2]), patch: BigInt(match[3]), prerelease: match[4] ?? '', build: match[5] ?? '' }
}

/** SemVer 2.0 precedence: prereleases sort before their release and build metadata is ignored. */
export function compareSemver(a: string, b: string) {
  const va = parseSemver(a), vb = parseSemver(b)
  const order = (x: bigint | string, y: bigint | string) => x === y ? 0 : x > y ? 1 : -1
  let cmp = order(va.major, vb.major) || order(va.minor, vb.minor) || order(va.patch, vb.patch)
  if (!cmp && va.prerelease !== vb.prerelease) {
    if (!va.prerelease || !vb.prerelease) cmp = va.prerelease ? -1 : 1
    else {
      const left = va.prerelease.split('.'), right = vb.prerelease.split('.')
      for (let i = 0; !cmp && i < Math.max(left.length, right.length); i++) {
        if (left[i] === undefined || right[i] === undefined) { cmp = left[i] === undefined ? -1 : 1; break }
        const leftNumber = /^\d+$/.test(left[i]), rightNumber = /^\d+$/.test(right[i])
        cmp = leftNumber && rightNumber ? order(BigInt(left[i]), BigInt(right[i])) : leftNumber !== rightNumber ? leftNumber ? -1 : 1 : order(left[i], right[i])
      }
    }
  }
  const { major, minor, patch, prerelease } = va
  // Releasing a prerelease finishes it: the next patch after 2.0.0-rc.1 is 2.0.0.
  const zeroPatch = prerelease && patch === 0n
  return {
    cmp,
    relation: cmp === 0 ? 'equal to' : cmp > 0 ? 'greater than' : 'less than',
    nextMajor: `${zeroPatch && minor === 0n ? major : major + 1n}.0.0`,
    nextMinor: `${major}.${zeroPatch ? minor : minor + 1n}.0`,
    nextPatch: `${major}.${minor}.${prerelease ? patch : patch + 1n}`,
  }
}

const CONTROL_NAMES = 'NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US'.split(' ')
const INVISIBLE: Record<number, string> = { 0x20: '␣', 0x7f: 'DEL', 0xa0: 'no-break space', 0xad: 'soft hyphen', 0x200b: 'zero-width space', 0x200c: 'zero-width non-joiner', 0x200d: 'zero-width joiner', 0x200e: 'left-to-right mark', 0x200f: 'right-to-left mark', 0x202a: 'left-to-right embedding', 0x202b: 'right-to-left embedding', 0x202c: 'pop direction', 0x202d: 'left-to-right override', 0x202e: 'right-to-left override', 0x2028: 'line separator', 0x2029: 'paragraph separator', 0x2060: 'word joiner', 0x3000: 'ideographic space', 0xfe0e: 'text style selector', 0xfe0f: 'emoji style selector', 0xfeff: 'byte order mark' }

export function inspectUnicode(text: string) {
  const enc = new TextEncoder()
  return Array.from(text).slice(0, 100).map(ch => {
    const cp = ch.codePointAt(0) ?? 0
    const utf8 = Array.from(enc.encode(ch), b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
    const label = CONTROL_NAMES[cp] ?? INVISIBLE[cp] ?? (/\p{M}/u.test(ch) ? `◌${ch}` : /\p{C}/u.test(ch) ? 'not displayable' : ch)
    return { char: ch, label, codePoint: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'), decimal: cp, utf8 }
  })
}
