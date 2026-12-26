import QRCode from 'qrcode'
import jsQR from 'jsqr'

export type QrEcLevel = 'L' | 'M' | 'Q' | 'H'
export type BarcodeKind = 'code128' | 'ean13' | 'upca'

export function generateQrSvg(payload: string, ecLevel: QrEcLevel = 'M'): { svg: string; modules: number; version: number } {
  if (!payload) throw new Error('Enter the content to encode.')
  let qr
  try { qr = QRCode.create(payload, { errorCorrectionLevel: ecLevel }) }
  catch { throw new Error('This content is too long for a QR code at this error correction level. Shorten it or choose level L.') }
  const size = qr.modules.size
  const data = qr.modules.data
  const margin = 4 // quiet zone required by ISO/IEC 18004
  const cell = 8
  const dim = (size + margin * 2) * cell
  const paths: string[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (data[r * size + c]) {
        paths.push(`M${(c + margin) * cell},${(r + margin) * cell}h${cell}v${cell}h-${cell}z`)
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="224" height="224" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#ffffff"/><path d="${paths.join('')}" fill="#0f172a"/></svg>`
  return { svg, modules: size, version: qr.version }
}

const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1')
export type WifiSecurity = 'WPA' | 'WEP' | 'nopass'
export function wifiPayload(ssid: string, password: string, security: WifiSecurity, hidden: boolean): string {
  if (!ssid) throw new Error('Enter the network name (SSID).')
  if (security !== 'nopass' && !password) throw new Error('Enter the password, or choose “No password”.')
  if (security === 'WPA' && (password.length < 8 || password.length > 63) && !/^[\da-f]{64}$/i.test(password)) throw new Error('WPA passwords have 8 to 63 characters.')
  return `WIFI:T:${security};S:${wifiEscape(ssid)};${security === 'nopass' ? '' : `P:${wifiEscape(password)};`}${hidden ? 'H:true;' : ''};`
}

export type Contact = { first: string; last: string; org: string; title: string; phone: string; email: string; url: string }
export function vcardPayload(c: Contact): string {
  const v = (s: string) => s.trim().replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1')
  const name = [c.first, c.last].map(s => s.trim()).filter(Boolean).join(' ') || c.org.trim()
  if (!name) throw new Error('Enter a name or an organisation.')
  if (c.email.trim() && !/^\S+@\S+\.\S+$/.test(c.email.trim())) throw new Error('Enter a complete email address.')
  const line = (key: string, value: string) => value.trim() ? [`${key}:${v(value)}`] : []
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${v(c.last)};${v(c.first)};;;`, `FN:${v(name)}`, ...line('ORG', c.org), ...line('TITLE', c.title),
    ...line('TEL;TYPE=CELL', c.phone), ...line('EMAIL', c.email), ...line('URL', c.url), 'END:VCARD'].join('\r\n')
}

export function decodeQrFromRgba(data: Uint8ClampedArray, width: number, height: number): string | null {
  const code = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })
  return code ? code.data : null
}

// ==========================================================================
// Real ISO/IEC 15417 Code 128B, EAN-13 & UPC-A Barcode Encoders
// ==========================================================================

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
const EAN13_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

// Code 128 patterns (values 0..106)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

export function eanCheckDigit(digits12: string): number {
  let sum = 0
  for (let i = 0; i < 12; i++) {
    sum += Number(digits12[i]) * (i % 2 === 0 ? 1 : 3)
  }
  return (10 - (sum % 10)) % 10
}

export function upcCheckDigit(digits11: string): number {
  let odd = 0, even = 0
  for (let i = 0; i < 11; i++) {
    if (i % 2 === 0) odd += Number(digits11[i])
    else even += Number(digits11[i])
  }
  return (10 - ((odd * 3 + even) % 10)) % 10
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Accepts spaces and hyphens, rejects anything else, and verifies a supplied check digit instead of silently replacing it. */
function gtinDigits(raw: string, name: string, length: number, check: (body: string) => number): { full: string } | { error: string } {
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(digits) || digits.length < length - 1 || digits.length > length) return { error: `Enter ${length - 1} or ${length} digits for ${name}.` }
  const body = digits.slice(0, length - 1), expected = String(check(body))
  if (digits.length === length && digits[length - 1] !== expected) return { error: `The check digit ${digits[length - 1]} is wrong. For ${body} it should be ${expected}.` }
  return { full: body + expected }
}

export function generateBarcodeSvg(kind: BarcodeKind, rawInput: string): { svg: string; encoded: string; error?: string } {
  if (kind === 'ean13') {
    const input = gtinDigits(rawInput, 'an EAN-13 barcode', 13, eanCheckDigit)
    if ('error' in input) return { svg: '', encoded: '', error: input.error }
    const { full } = input
    const parity = EAN13_PARITY[Number(full[0])]!
    let bits = '101'
    for (let i = 1; i <= 6; i++) {
      const d = Number(full[i])
      bits += parity[i - 1] === 'L' ? EAN_L[d] : EAN_G[d]
    }
    bits += '01010'
    for (let i = 7; i <= 12; i++) bits += EAN_R[Number(full[i])]
    bits += '101'
    return { svg: renderBitsSvg(bits, full), encoded: full }
  }

  if (kind === 'upca') {
    const input = gtinDigits(rawInput, 'a UPC-A barcode', 12, upcCheckDigit)
    if ('error' in input) return { svg: '', encoded: '', error: input.error }
    const { full } = input
    let bits = '101'
    for (let i = 0; i < 6; i++) bits += EAN_L[Number(full[i])]
    bits += '01010'
    for (let i = 6; i < 12; i++) bits += EAN_R[Number(full[i])]
    bits += '101'
    return { svg: renderBitsSvg(bits, full), encoded: full }
  }

  // Code 128B (supports printable ASCII 32..126)
  const clean = rawInput
  if (!clean) return { svg: '', encoded: '', error: 'Enter the text to encode.' }
  if (/[^\x20-\x7e]/.test(clean)) return { svg: '', encoded: '', error: 'Code 128B supports only basic Latin letters, digits and punctuation. Use a QR code for other characters.' }
  if (clean.length > 80) return { svg: '', encoded: '', error: 'Use at most 80 characters. Longer barcodes do not scan reliably.' }
  const codes: number[] = [104] // Start Code B
  let checksum = 104
  for (let i = 0; i < clean.length; i++) {
    const val = clean.charCodeAt(i) - 32
    codes.push(val)
    checksum += val * (i + 1)
  }
  codes.push(checksum % 103)
  codes.push(106) // Stop

  let bits = ''
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code]!
    for (let i = 0; i < pattern.length; i++) {
      bits += (i % 2 === 0 ? '1' : '0').repeat(Number(pattern[i]))
    }
  }
  return { svg: renderBitsSvg(bits, clean), encoded: clean }
}

function renderBitsSvg(bits: string, label: string): string {
  const quiet = 10
  const moduleW = 2
  const totalW = (bits.length + quiet * 2) * moduleW
  const barH = 74
  const rects: string[] = []
  let i = 0
  while (i < bits.length) {
    if (bits[i] === '1') {
      let j = i
      while (j < bits.length && bits[j] === '1') j++
      rects.push(`<rect x="${(quiet + i) * moduleW}" y="10" width="${(j - i) * moduleW}" height="${barH}" fill="#0f172a"/>`)
      i = j
    } else {
      i++
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} 106" width="${totalW}" height="106" style="max-width:100%" role="img" aria-label="Barcode ${escapeXml(label)}"><rect width="100%" height="100%" fill="#ffffff"/>${rects.join('')}<text x="50%" y="100" text-anchor="middle" font-family="ui-monospace, monospace" font-size="13" fill="#0f172a">${escapeXml(label)}</text></svg>`
}
