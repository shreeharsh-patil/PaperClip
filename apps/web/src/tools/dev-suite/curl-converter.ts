import { bytesToBase64 } from './encodings'

type CurlRequest = { url: string; method: string; headers: [string, string][]; body?: string }

const ANSI: Record<string, string> = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }

/** Bash $'…' quoting, which browsers use for "Copy as cURL". Returns the text and the index of the closing quote. */
function ansiQuoted(source: string, start: number): [string, number] {
  let out = '', i = start
  while (i < source.length) {
    if (source[i] === "'") return [out, i]
    if (source[i] !== '\\') { out += source[i++]; continue }
    const rest = source.slice(i, i + 10)
    const unicode = /^\\u([\da-f]{1,4})|^\\U([\da-f]{1,8})/i.exec(rest)
    const bytes = /^(?:\\x[\da-f]{1,2}|\\[0-7]{1,3})+/i.exec(source.slice(i))
    if (unicode) { out += String.fromCodePoint(parseInt(unicode[1] ?? unicode[2], 16)); i += unicode[0].length }
    else if (bytes) {
      const values = bytes[0].split('\\').slice(1).map(part => part[0] === 'x' ? parseInt(part.slice(1), 16) : parseInt(part, 8) & 255)
      out += new TextDecoder().decode(Uint8Array.from(values)); i += bytes[0].length
    } else {
      const char = source[i + 1] ?? ''
      out += ANSI[char] ?? (/['"\\?]/.test(char) ? char : '\\' + char); i += 2
    }
  }
  throw new Error('A quoted argument is not closed.')
}

function tokenize(source: string): string[] {
  const tokens: string[] = []
  let word = '', started = false, quote = ''
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (!quote && /\s/.test(char)) {
      if (started) { tokens.push(word); word = ''; started = false }
      continue
    }
    if (quote === "'") {
      if (char === "'") quote = ''; else word += char
      started = true; continue
    }
    if (char === '\\') {
      const next = source[++i]
      if (next === undefined) throw new Error('The command ends with an incomplete escape.')
      if (next === '\n') continue
      if (next === '\r' && source[i + 1] === '\n') { i++; continue }
      // Inside double quotes a shell keeps the backslash unless it escapes $ ` " or \.
      word += quote && !/[$`"\\]/.test(next) ? '\\' + next : next
      started = true; continue
    }
    if (quote === '"' && char === '"') { quote = ''; started = true; continue }
    if (!quote && char === '$' && source[i + 1] === "'") {
      const [text, end] = ansiQuoted(source, i + 2)
      word += text; i = end; started = true; continue
    }
    if (!quote && (char === "'" || char === '"')) { quote = char; started = true; continue }
    if (char === '`' || (char === '$' && /[\w{(@*#?$!-]/.test(source[i + 1] ?? ''))) throw new Error('Shell variables and command substitution are not supported. Enter their literal values.')
    if (!quote && /[|&;<>()]/.test(char)) throw new Error(`An unquoted “${char}” ends the curl command in a shell. Put the URL or value in quotes and remove pipes or redirects.`)
    if (!quote && char === '#' && !started) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i++
      continue
    }
    word += char; started = true
  }
  if (quote) throw new Error('A quoted argument is not closed.')
  if (started) tokens.push(word)
  return tokens
}

// Options that change curl's own output or connection, not the request a browser would send.
const IGNORED = new Set(['-L', '--location', '-s', '--silent', '-S', '--show-error', '--compressed', '-v', '--verbose', '-i', '--include', '-f', '--fail', '-g', '--globoff', '-N', '--no-buffer', '-#', '--progress-bar', '--http1.1', '--http2'])
const VALUED = 'XHduAbeFTomwxcKrEUCDtyYzPQ'

/** Split `-sSL`, `-XPOST` and `-d'x'` into separate arguments, as curl reads them. */
function expandShortOptions(args: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!/^-[A-Za-z#]./.test(arg)) {
      out.push(arg)
      // The next argument belongs to this option even if it starts with a dash.
      if ((/^-[A-Za-z]$/.test(arg) && VALUED.includes(arg[1])) || /^--(?:request|header|data(?:-raw|-binary|-ascii|-urlencode)?|json|url|user|user-agent)$/.test(arg)) { if (i + 1 < args.length) out.push(args[++i]) }
      continue
    }
    for (let at = 1; at < arg.length; at++) {
      out.push('-' + arg[at])
      if (!VALUED.includes(arg[at])) continue
      if (at + 1 < arg.length) out.push(arg.slice(at + 1))
      else if (i + 1 < args.length) out.push(args[++i])
      break
    }
  }
  return out
}

const urlEncode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())

export function parseCurl(source: string): CurlRequest {
  const tokens = tokenize(source.replace(/^\s*\$\s+/, ''))
  if (!/^curl(?:\.exe)?$/.test(tokens.shift() ?? '')) throw new Error('Start with a curl command.')
  const args = expandShortOptions(tokens)
  const headers: [string, string][] = [], bodies: string[] = []
  let url = '', method = '', asQuery = false, json = false
  const value = (index: number) => {
    if (index + 1 >= args.length) throw new Error(`Missing value after ${args[index]}.`)
    return args[index + 1]
  }
  const has = (name: string) => headers.some(([header]) => header.toLowerCase() === name)
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-X' || arg === '--request') method = value(i++)
    else if (arg === '-H' || arg === '--header') {
      const header = value(i++), empty = /^([^:;]+);\s*$/.exec(header), colon = header.indexOf(':')
      if (!empty && colon <= 0) throw new Error('Headers must use the form Name: value.')
      const name = empty ? empty[1].trim() : header.slice(0, colon).trim(), headerValue = empty ? '' : header.slice(colon + 1).trim()
      if (!headerValue && !empty) throw new Error('Removing a default header is not supported by browser fetch.')
      if (/^(?:accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|connection|content-length|cookie|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via)$/i.test(name) || /^(?:proxy-|sec-)/i.test(name)) throw new Error(`Browser fetch cannot set the ${name} header.`)
      headers.push([name, headerValue])
    } else if (['-d', '--data', '--data-ascii', '--data-raw', '--data-binary', '--json'].includes(arg)) {
      const body = value(i++)
      if (body.startsWith('@') && arg !== '--data-raw') throw new Error('Reading request bodies from files is not supported.')
      if (arg === '--json') json = true
      bodies.push(body)
    } else if (arg === '--data-urlencode') {
      const text = value(i++), split = /^([^=@]*)([=@])([^]*)$/.exec(text)
      if (split?.[2] === '@') throw new Error('Reading request bodies from files is not supported.')
      bodies.push(split ? (split[1] ? split[1] + '=' : '') + urlEncode(split[3]) : urlEncode(text))
    } else if (arg === '-G' || arg === '--get') asQuery = true
    else if (arg === '-u' || arg === '--user') {
      const user = value(i++)
      if (!user.includes(':')) throw new Error('Add the password after -u as user:password. curl would prompt for it.')
      headers.push(['Authorization', `Basic ${bytesToBase64(new TextEncoder().encode(user))}`])
    } else if (arg === '-A' || arg === '--user-agent') headers.push(['User-Agent', value(i++)])
    else if (arg === '-b' || arg === '--cookie') throw new Error('Browser fetch cannot set the Cookie header. Remove -b and sign in to the site instead.')
    else if (arg === '-F' || arg === '--form') throw new Error('Multipart forms (-F) are not supported. Build a FormData body in your own code.')
    else if (arg === '--url') {
      if (url) throw new Error('Only one URL is supported.')
      url = value(i++)
    } else if (arg === '-I' || arg === '--head') method ||= 'HEAD'
    else if (IGNORED.has(arg)) continue
    else if (arg.startsWith('-')) throw new Error(`Unsupported curl option: ${arg}.`)
    else if (!url) url = arg
    else throw new Error('Only one URL is supported.')
  }
  // curl assumes http:// when the scheme is missing.
  if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url)) url = `http://${url}`
  try { if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error() }
  catch { throw new Error('Enter one valid HTTP or HTTPS URL.') }
  let body = bodies.length ? bodies.join(json ? '' : '&') : undefined
  if (asQuery && body !== undefined) {
    const [, base, hash] = /^([^#]*)(#[^]*)?$/.exec(url)!
    url = base + (base.includes('?') ? /[?&]$/.test(base) ? '' : '&' : '?') + body + (hash ?? '')
    body = undefined
  }
  method = (method || (body !== undefined ? 'POST' : 'GET')).toUpperCase()
  if (!/^[A-Z]+$/.test(method)) throw new Error('Enter a valid HTTP method.')
  if (['CONNECT', 'TRACE', 'TRACK'].includes(method)) throw new Error(`Browser fetch does not support the ${method} method.`)
  if (body !== undefined && ['GET', 'HEAD'].includes(method)) throw new Error(`${method} requests with a body cannot be generated for browser fetch.`)
  if (body !== undefined && !has('content-type')) headers.push(['Content-Type', json ? 'application/json' : 'application/x-www-form-urlencoded'])
  if (json && !has('accept')) headers.push(['Accept', 'application/json'])
  return { url, method, headers, body }
}

export function convertCurlToFetch(source: string): string {
  const request = parseCurl(source)
  const options = {
    method: request.method,
    ...(request.headers.length ? { headers: request.headers } : {}),
    ...(request.body !== undefined ? { body: request.body } : {}),
  }
  return `const response = await fetch(${JSON.stringify(request.url)}, ${JSON.stringify(options, null, 2)});\nconst body = await response.text();`
}
