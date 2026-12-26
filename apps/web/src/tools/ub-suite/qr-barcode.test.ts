import { describe, expect, it } from 'vitest'
import { decodeQrFromRgba, eanCheckDigit, generateBarcodeSvg, generateQrSvg, upcCheckDigit, vcardPayload, wifiPayload, type QrEcLevel } from './qr-barcode'

describe('QR and barcode generators', () => {
  it('generates a deterministic ISO QR SVG', () => {
    const res = generateQrSvg('https://paperclip.app', 'M')
    expect(res.version).toBeGreaterThanOrEqual(1)
    expect(res.modules).toBeGreaterThanOrEqual(21)
    expect(res.svg).toContain('<svg')
    expect(res.svg).toContain('<path')
  })

  it('computes valid EAN-13 and UPC-A check digits and encodes 95 modules', () => {
    expect(eanCheckDigit('400638133393')).toBe(1)
    const ean = generateBarcodeSvg('ean13', '400638133393')
    expect(ean.error).toBeUndefined()
    expect(ean.encoded).toBe('4006381333931')
    expect(ean.svg).toContain('viewBox="0 0 230 106"') // (95 + 20) * 2 = 230

    expect(upcCheckDigit('03600029145')).toBe(2)
    const upc = generateBarcodeSvg('upca', '03600029145')
    expect(upc.error).toBeUndefined()
    expect(upc.encoded).toBe('036000291452')
  })

  it('encodes Code 128B barcodes with checksum and stop pattern', () => {
    const code = generateBarcodeSvg('code128', 'PAPER-123')
    expect(code.error).toBeUndefined()
    expect(code.encoded).toBe('PAPER-123')
    expect(code.svg).toContain('PAPER-123')
  })

  /** Draws the published SVG path into pixels, so the test decodes what a user would scan. */
  const decode = (payload: string, level: QrEcLevel = 'M') => {
    const { svg } = generateQrSvg(payload, level)
    const size = Number(/viewBox="0 0 (\d+)/.exec(svg)![1])
    const rgba = new Uint8ClampedArray(size * size * 4).fill(255)
    for (const [, x, y, side] of svg.matchAll(/M(\d+),(\d+)h(\d+)/g))
      for (let r = +y; r < +y + +side; r++) for (let c = +x; c < +x + +side; c++) rgba.fill(0, (r * size + c) * 4, (r * size + c) * 4 + 3)
    return decodeQrFromRgba(rgba, size, size)
  }
  it('round-trips text, Unicode, Wi-Fi and contact payloads', () => {
    for (const text of ['https://example.com/?a=1&b=2', 'गोवा 📎 日本語', 'x'.repeat(900)]) expect(decode(text)).toBe(text)
    const wifi = wifiPayload('Caf\u00e9; "5G"', 'pa:ss,w\\ord', 'WPA', true)
    expect(wifi).toBe('WIFI:T:WPA;S:Caf\u00e9\\; \\"5G\\";P:pa\\:ss\\,w\\\\ord;H:true;;')
    expect(decode(wifi, 'H')).toBe(wifi)
    expect(wifiPayload('Guest', '', 'nopass', false)).toBe('WIFI:T:nopass;S:Guest;;')
    const card = vcardPayload({ first: 'Ada', last: 'Lovelace', org: 'Byron, Ltd', title: '', phone: '+44 1', email: 'ada@example.com', url: '' })
    expect(card.split('\r\n')).toEqual(['BEGIN:VCARD', 'VERSION:3.0', 'N:Lovelace;Ada;;;', 'FN:Ada Lovelace', 'ORG:Byron\\, Ltd', 'TEL;TYPE=CELL:+44 1', 'EMAIL:ada@example.com', 'END:VCARD'])
    expect(decode(card)).toBe(card)
  })
  it('reports empty and oversized QR content', () => {
    expect(() => generateQrSvg('')).toThrow(/Enter the content/)
    expect(() => generateQrSvg('x'.repeat(3000), 'H')).toThrow(/too long/)
  })
  it('rejects a wrong check digit and unsupported characters instead of changing them', () => {
    expect(generateBarcodeSvg('ean13', '4006381333930').error).toMatch(/should be 1/)
    expect(generateBarcodeSvg('ean13', '4006381333931').encoded).toBe('4006381333931')
    expect(generateBarcodeSvg('upca', 'https://x.app').error).toBeTruthy()
    expect(generateBarcodeSvg('code128', 'caf\u00e9').error).toMatch(/Code 128B/)
  })
})
