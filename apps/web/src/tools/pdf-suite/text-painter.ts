import { StandardFonts, degrees, rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'

export type TextStyle = { size: number; bold?: boolean; italic?: boolean; mono?: boolean }
export type TextPlacement = TextStyle & { x: number; y: number; color?: RGB; opacity?: number; rotate?: number }

const RASTER_SCALE = 3
/** Characters that have no glyph and only confuse layout. */
export const cleanText = (text: string) => text.normalize('NFC')
  .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
  .replace(/\t/g, '    ')
  .replace(/[\u0000-\u001f\u007f\u00ad\u200b\u2060\ufeff]/g, '')

/**
 * Draws text with the built-in PDF fonts, and falls back to a transparent image
 * for scripts those fonts cannot encode (Devanagari, CJK, Greek, emoji…), so
 * nothing is silently dropped.
 */
export class TextPainter {
  usedImages = false
  private fonts = new Map<string, PDFFont>()
  private images = new Map<string, { image: PDFImage; width: number; height: number; descent: number }>()
  private context: CanvasRenderingContext2D | null | undefined
  private constructor(private readonly document: PDFDocument) {}

  static async create(document: PDFDocument) {
    const painter = new TextPainter(document)
    const faces: [string, StandardFonts][] = [
      ['', StandardFonts.Helvetica], ['b', StandardFonts.HelveticaBold], ['i', StandardFonts.HelveticaOblique],
      ['bi', StandardFonts.HelveticaBoldOblique], ['m', StandardFonts.Courier],
    ]
    for (const [key, face] of faces) painter.fonts.set(key, await document.embedFont(face))
    return painter
  }

  private font(style: TextStyle) {
    return this.fonts.get(style.mono ? 'm' : `${style.bold ? 'b' : ''}${style.italic ? 'i' : ''}`)!
  }

  canEncode(text: string, style: TextStyle = { size: 12 }) {
    try { this.font(style).encodeText(text); return true } catch { return false }
  }

  private css(style: TextStyle, scale = 1) {
    return `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${style.size * scale}px ${style.mono ? 'monospace' : 'Arial, "Nirmala UI", "Noto Sans", system-ui, sans-serif'}`
  }

  private canvas(text: string) {
    if (this.context === undefined) this.context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    if (!this.context) {
      const missing = [...text].find(char => !this.canEncode(char)) ?? text
      throw new Error(`The character “${missing}” cannot be written with the built-in PDF fonts here.`)
    }
    return this.context
  }

  width(text: string, style: TextStyle) {
    if (!text) return 0
    if (this.canEncode(text, style)) return this.font(style).widthOfTextAtSize(text, style.size)
    const context = this.canvas(text)
    context.font = this.css(style, RASTER_SCALE)
    return context.measureText(text).width / RASTER_SCALE
  }

  async draw(page: PDFPage, text: string, place: TextPlacement) {
    if (!text.trim()) return
    const color = place.color ?? rgb(.06, .09, .16)
    const turn = place.rotate ?? 0
    if (this.canEncode(text, place)) {
      page.drawText(text, { x: place.x, y: place.y, size: place.size, font: this.font(place), color, opacity: place.opacity, rotate: degrees(turn) })
      return
    }
    const picture = await this.picture(text, place, color)
    const radians = turn * Math.PI / 180
    page.drawImage(picture.image, {
      x: place.x + Math.sin(radians) * picture.descent, y: place.y - Math.cos(radians) * picture.descent,
      width: picture.width, height: picture.height, opacity: place.opacity, rotate: degrees(turn),
    })
    this.usedImages = true
  }

  private async picture(text: string, style: TextStyle, color: RGB) {
    const paint = `rgb(${[color.red, color.green, color.blue].map(value => Math.round(value * 255)).join(' ')})`
    const key = `${this.css(style)}|${paint}|${text}`
    const known = this.images.get(key)
    if (known) return known
    const width = this.width(text, style)
    const ascent = style.size * 1.25, descent = style.size * .45
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(width * RASTER_SCALE)); canvas.height = Math.max(1, Math.ceil((ascent + descent) * RASTER_SCALE))
    const context = canvas.getContext('2d')!
    context.font = this.css(style, RASTER_SCALE); context.fillStyle = paint; context.textBaseline = 'alphabetic'
    context.fillText(text, 0, ascent * RASTER_SCALE)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not draw text in this script.')
    const picture = {
      image: await this.document.embedPng(await blob.arrayBuffer()),
      width: canvas.width / RASTER_SCALE, height: canvas.height / RASTER_SCALE, descent,
    }
    canvas.width = canvas.height = 0
    this.images.set(key, picture)
    return picture
  }
}
