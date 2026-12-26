// Text encodings with strict decoding: malformed input is reported, never silently dropped.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function utf8(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error('The decoded bytes are not UTF-8 text. This looks like binary data.') }
}

/** Decode standard or URL-safe Base64, with or without padding and line breaks. */
export function base64ToBytes(source: string): Uint8Array {
  const clean = source.replace(/\s/g, '').replace(/^data:[^,]*;base64,/i, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.replace(/=+$/, '').length % 4 === 1) throw new Error('This is not valid Base64.')
  return Uint8Array.from(atob(clean.replace(/=+$/, '')), char => char.charCodeAt(0))
}

export const decodeBase64Text = (source: string) => utf8(base64ToBytes(source))

export function encodeBase32(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bits = 0, value = 0, out = ''
  for (const b of bytes) {
    value = ((value & 0xff) << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  while (out.length % 8 !== 0) out += '='
  return out
}

export function decodeBase32Text(source: string): string {
  const clean = source.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '')
  if (/[^A-Z2-7]/.test(clean)) throw new Error('Base32 uses only the letters A–Z and the digits 2–7.')
  if ([1, 3, 6].includes(clean.length % 8)) throw new Error('This Base32 text is incomplete.')
  let bits = 0, value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    value = ((value & 0xff) << 5) | B32.indexOf(ch)
    bits += 5
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8 }
  }
  return utf8(new Uint8Array(bytes))
}

export const encodeBinary = (text: string) => Array.from(new TextEncoder().encode(text), b => b.toString(2).padStart(8, '0')).join(' ')
export const encodeOctal = (text: string) => Array.from(new TextEncoder().encode(text), b => b.toString(8).padStart(3, '0')).join(' ')

function decodeGroups(source: string, radix: 2 | 8, width: number, name: string): string {
  const trimmed = source.trim()
  if (!trimmed) return ''
  let groups = trimmed.split(/[\s,]+/)
  if (groups.length === 1 && groups[0].length > width) {
    if (groups[0].length % width) throw new Error(`Enter ${name} bytes of ${width} digits each.`)
    groups = groups[0].match(new RegExp(`.{${width}}`, 'g'))!
  }
  const digits = radix === 2 ? /^[01]{1,8}$/ : /^[0-7]{1,3}$/
  return utf8(Uint8Array.from(groups, group => {
    const value = digits.test(group) ? parseInt(group, radix) : 256
    if (value > 255) throw new Error(`“${group.slice(0, 20)}” is not a ${name} byte.`)
    return value
  }))
}

export const decodeBinary = (source: string) => decodeGroups(source, 2, 8, 'binary')
export const decodeOctal = (source: string) => decodeGroups(source, 8, 3, 'octal')

export const encodeCodePoints = (text: string) =>
  Array.from(text, c => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ')

export function decodeCodePoints(source: string): string {
  return source.trim().split(/[\s,]+/).filter(Boolean).map(token => {
    const match = /^(?:U\+|0x|\\u\{?)?([0-9a-f]{1,6})\}?$/i.exec(token)
    const value = match ? parseInt(match[1], 16) : -1
    if (value < 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) throw new Error(`“${token.slice(0, 20)}” is not a Unicode code point such as U+1F4CE.`)
    return String.fromCodePoint(value)
  }).join('')
}
