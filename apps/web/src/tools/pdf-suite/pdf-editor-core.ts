import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib'
import { angle, dimensions, toPdf, type Angle } from '../pdf-studio/studio'
import { keepDetails, PageCopier } from './copy-pages'
import { flattenPdfForm, type FormScan, type FormValue } from './pdf-form-core'
import { openPdf } from './pdfjs-open'
import { cleanText, TextPainter } from './text-painter'

export type MarkType =
  | 'text'
  | 'signature'
  | 'initials'
  | 'image'
  | 'stamp'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'redact'
  | 'whiteout'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'draw'
  | 'note'

export type FontFamily = 'sans' | 'serif' | 'mono' | 'script'
export type TextAlign = 'left' | 'center' | 'right'
export type SignatureStyle = 'script' | 'serif' | 'flowing' | 'clean'
export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }
export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w'

/**
 * Every mark lives in normalized visual page coordinates (0..1) relative to the
 * page's displayed crop box, origin at top-left after /Rotate and user rotation.
 * That guarantees exact parity between canvas preview, vector export, and
 * rasterized redaction export across 0°/90°/180°/270° pages.
 */
export type Mark = {
  id: number
  type: MarkType
  x: number
  y: number
  w: number
  h: number
  /** Endpoints for line/arrow, or polyline points for freehand draw/legacy signature. */
  points?: Point[]
  /** Multiple freehand strokes in normalized visual page coords. */
  strokes?: Point[][]
  text?: string
  fontFamily?: FontFamily
  fontSize?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  align?: TextAlign
  lineHeight?: number
  color?: string
  bgColor?: string
  fillColor?: string
  strokeWidth?: number
  opacity?: number
  imageData?: string
  imageRatio?: number
  signatureKind?: 'draw' | 'type' | 'upload'
  label?: string
  /** Optional mark rotation in degrees (clockwise). Reserved for text/image. */
  rotation?: number
}

export type EditorSource = {
  id: number
  file: File
  task: ReturnType<typeof openPdf>
  doc: PDFDocumentProxy
  form: FormScan
}

export type PageEntry = {
  id: number
  source: number
  index: number
  /** User-applied clockwise rotation delta (0, 90, 180, 270). */
  rotation: number
  /** Optional blank page created locally. */
  blank?: boolean
}

export type PdfEditorOptions = {
  sources: EditorSource[]
  pages: PageEntry[]
  marks: Record<number, Mark[]>
  formValues: Record<number, Record<string, FormValue>>
  fileName?: string
  producer?: string
}

export const INK_SWATCHES = ['#14161a', '#152b84', '#b42318', '#0b7a48', '#6b2394', '#8a5a00'] as const
export const HIGHLIGHT_SWATCHES = ['#ffdc20', '#5fe0a0', '#6fb6ff', '#ff9ec2', '#ffb86c'] as const

export const SIGNATURE_STYLES: ReadonlyArray<{ id: SignatureStyle; label: string; fontCss: string; italic?: boolean; weight?: number }> = [
  { id: 'script', label: 'Classic script', fontCss: '"Segoe Script", "Apple Chancery", "Snell Roundhand", "Brush Script MT", "Lucida Handwriting", Georgia, cursive', weight: 400 },
  { id: 'serif', label: 'Italic serif', fontCss: '"Instrument Serif", "Newsreader Variable", Georgia, "Times New Roman", serif', italic: true, weight: 400 },
  { id: 'flowing', label: 'Brush ink', fontCss: '"Brush Script MT", "Lucida Handwriting", "Segoe Script", "Instrument Serif", Georgia, cursive', italic: true, weight: 600 },
  { id: 'clean', label: 'Clean sans', fontCss: '"Instrument Sans Variable", "Inter Variable", system-ui, sans-serif', italic: false, weight: 600 },
]

export const FONT_CSS: Record<FontFamily, string> = {
  sans: '"Inter Variable", "Instrument Sans Variable", Arial, Helvetica, sans-serif',
  serif: '"Newsreader Variable", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Cascadia Code", Consolas, Menlo, monospace',
  script: '"Segoe Script", "Instrument Serif", "Brush Script MT", Georgia, cursive',
}

export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value))

export function isImageLike(type: string): type is 'signature' | 'initials' | 'image' | 'stamp' {
  return type === 'signature' || type === 'initials' || type === 'image' || type === 'stamp'
}

export function isAspectLocked(mark: Mark) {
  return isImageLike(mark.type) && Boolean(mark.imageData)
}

export function isLineLike(type: string): type is 'line' | 'arrow' {
  return type === 'line' || type === 'arrow'
}

export function hexToRgbValues(hex: string | undefined, fallback: [number, number, number] = [0.08, 0.09, 0.1]): [number, number, number] {
  if (!hex) return fallback
  const clean = hex.trim().replace(/^#/, '')
  const full = clean.length === 3 ? clean.split('').map(ch => ch + ch).join('') : clean
  if (!/^[0-9a-f]{6}$/i.test(full)) return fallback
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ]
}

export function hexToPdfRgb(hex: string | undefined, fallback: [number, number, number] = [0.08, 0.09, 0.1]): RGB {
  const [r, g, b] = hexToRgbValues(hex, fallback)
  return rgb(r, g, b)
}

export function hexToRgba(hex: string | undefined, alpha: number, fallback = '#14161a') {
  const [r, g, b] = hexToRgbValues(hex ?? fallback, hexToRgbValues(fallback))
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${clamp(alpha)})`
}

export function normalizeRect(a: Point, b: Point): Rect {
  const x = clamp(Math.min(a.x, b.x))
  const y = clamp(Math.min(a.y, b.y))
  const x2 = clamp(Math.max(a.x, b.x))
  const y2 = clamp(Math.max(a.y, b.y))
  return { x, y, w: x2 - x, h: y2 - y }
}

/** Bounds of a mark in normalized visual page coords [0..1]. */
export function markBounds(mark: Mark): Rect {
  if (mark.type === 'note') {
    return { x: clamp(mark.x, 0, 0.96), y: clamp(mark.y, 0, 0.96), w: Math.max(mark.w, 0.04), h: Math.max(mark.h, 0.036) }
  }
  if (mark.type === 'draw' && mark.strokes?.length) {
    let minX = 1, minY = 1, maxX = 0, maxY = 0
    let count = 0
    for (const stroke of mark.strokes) {
      for (const pt of stroke) {
        minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y)
        maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y)
        count++
      }
    }
    if (count) return { x: minX, y: minY, w: Math.max(0.015, maxX - minX), h: Math.max(0.015, maxY - minY) }
  }
  if (mark.points?.length && (isLineLike(mark.type) || mark.type === 'draw' || (mark.type === 'signature' && !mark.imageData))) {
    let minX = 1, minY = 1, maxX = 0, maxY = 0
    for (const pt of mark.points) {
      minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y)
      maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y)
    }
    return { x: minX, y: minY, w: Math.max(0.015, maxX - minX), h: Math.max(0.015, maxY - minY) }
  }
  return { x: mark.x, y: mark.y, w: Math.max(0.01, mark.w), h: Math.max(0.01, mark.h) }
}

/** Shifts a mark by (dx, dy) in normalized visual coords while keeping it inside the page. */
export function moveMark(mark: Mark, dx: number, dy: number): Mark {
  const b = markBounds(mark)
  const clampedDx = clamp(b.x + dx, 0, Math.max(0, 1 - b.w)) - b.x
  const clampedDy = clamp(b.y + dy, 0, Math.max(0, 1 - b.h)) - b.y
  const next: Mark = {
    ...mark,
    x: clamp(mark.x + clampedDx, 0, Math.max(0, 1 - mark.w)),
    y: clamp(mark.y + clampedDy, 0, Math.max(0, 1 - mark.h)),
  }
  if (mark.points?.length) next.points = mark.points.map(p => ({ x: clamp(p.x + clampedDx), y: clamp(p.y + clampedDy) }))
  if (mark.strokes?.length) next.strokes = mark.strokes.map(s => s.map(p => ({ x: clamp(p.x + clampedDx), y: clamp(p.y + clampedDy) })))
  return next
}

/** Resizes a mark from a corner/side handle while preserving aspect ratio for signatures/images. */
export function resizeMark(
  mark: Mark,
  handle: Handle,
  dx: number,
  dy: number,
  pageAspect = 595.28 / 841.89,
): Mark {
  const minW = 0.025
  const minH = mark.type === 'text' ? 0.02 : mark.type === 'underline' || mark.type === 'strike' ? 0.008 : 0.018
  if (isLineLike(mark.type) && mark.points?.length === 2) {
    const [a, b] = mark.points
    const nextA = { ...a }
    const nextB = { ...b }
    if (handle.includes('w')) nextA.x = clamp(a.x + dx)
    if (handle.includes('e')) nextB.x = clamp(b.x + dx)
    if (handle.includes('n')) nextA.y = clamp(a.y + dy)
    if (handle.includes('s')) nextB.y = clamp(b.y + dy)
    const rect = normalizeRect(nextA, nextB)
    return { ...mark, ...rect, points: [nextA, nextB] }
  }
  const orig = markBounds(mark)
  let left = orig.x
  let top = orig.y
  let right = orig.x + orig.w
  let bottom = orig.y + orig.h

  if (handle.includes('w')) left = clamp(orig.x + dx, 0, right - minW)
  if (handle.includes('e')) right = clamp(orig.x + orig.w + dx, left + minW, 1)
  if (handle.includes('n')) top = clamp(orig.y + dy, 0, bottom - minH)
  if (handle.includes('s')) bottom = clamp(orig.y + orig.h + dy, top + minH, 1)

  let w = right - left
  let h = bottom - top

  if (isAspectLocked(mark) && handle.length === 2) {
    const ratio = mark.imageRatio && Number.isFinite(mark.imageRatio) && mark.imageRatio > 0
      ? mark.imageRatio
      : (orig.w * pageAspect) / Math.max(0.001, orig.h)
    // In normalized coords, w_norm / h_norm = ratio / pageAspect
    const normRatio = ratio / Math.max(0.05, pageAspect)
    const droveByWidth = Math.abs(dx) >= Math.abs(dy)
    if (droveByWidth) h = w / normRatio
    else w = h * normRatio
    if (handle.includes('w')) left = right - w
    else right = left + w
    if (handle.includes('n')) top = bottom - h
    else bottom = top + h
    // Clamp while keeping aspect ratio intact
    if (left < 0) { const s = right / w; w *= s; h *= s; left = 0; top = handle.includes('n') ? bottom - h : top }
    if (right > 1) { const s = (1 - left) / w; w *= s; h *= s; right = 1; top = handle.includes('n') ? bottom - h : top }
    if (top < 0) { const s = bottom / h; w *= s; h *= s; top = 0; left = handle.includes('w') ? right - w : left }
    if (bottom > 1) { const s = (1 - top) / h; w *= s; h *= s; bottom = 1; left = handle.includes('w') ? right - w : left }
    if (w < minW) { w = minW; h = w / normRatio; if (handle.includes('w')) left = right - w; if (handle.includes('n')) top = bottom - h }
  }

  const next: Mark = { ...mark, x: clamp(left), y: clamp(top), w: Math.max(minW, w), h: Math.max(minH, h) }
  if (mark.strokes?.length || (mark.points?.length && mark.type === 'draw') || (mark.points?.length && mark.type === 'signature' && !mark.imageData)) {
    const sx = orig.w > 0 ? next.w / orig.w : 1
    const sy = orig.h > 0 ? next.h / orig.h : 1
    const remap = (p: Point): Point => ({
      x: clamp(next.x + (p.x - orig.x) * sx),
      y: clamp(next.y + (p.y - orig.y) * sy),
    })
    if (mark.strokes?.length) next.strokes = mark.strokes.map(s => s.map(remap))
    if (mark.points?.length) next.points = mark.points.map(remap)
  }
  return next
}

function pointToSegmentDist(p: Point, a: Point, b: Point) {
  const vx = b.x - a.x, vy = b.y - a.y
  const lenSq = vx * vx + vy * vy
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq)
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy))
}

export function normalizeAngle(deg: number): number {
  const mod = ((deg % 360) + 360) % 360
  return mod > 180 ? mod - 360 : mod
}

function visualRotatedPoint(cx: number, cy: number, localX: number, localY: number, thetaRad: number) {
  const cos = Math.cos(thetaRad), sin = Math.sin(thetaRad)
  return { left: cx + localX * cos - localY * sin, top: cy + localX * sin + localY * cos }
}

/** Rotates a mark by deltaDeg clockwise around its center in real page-point aspect space. */
export function rotateMarkByAngle(mark: Mark, deltaDeg: number, pageW = 612, pageH = 792): Mark {
  if (!deltaDeg) return mark
  const b = markBounds(mark)
  if (mark.strokes?.length || mark.points?.length) {
    const cx = (b.x + b.w / 2) * pageW
    const cy = (b.y + b.h / 2) * pageH
    const rad = (deltaDeg * Math.PI) / 180
    const cos = Math.cos(rad), sin = Math.sin(rad)
    const rot = (p: Point): Point => {
      const dx = p.x * pageW - cx, dy = p.y * pageH - cy
      return { x: (cx + dx * cos - dy * sin) / pageW, y: (cy + dx * sin + dy * cos) / pageH }
    }
    const strokes = mark.strokes?.map(s => s.map(rot))
    const points = mark.points?.map(rot)
    const allPts = [...(strokes ? strokes.flat() : []), ...(points ?? [])]
    if (!allPts.length) return mark
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of allPts) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
    const shiftX = minX < 0 ? -minX : maxX > 1 ? 1 - maxX : 0
    const shiftY = minY < 0 ? -minY : maxY > 1 ? 1 - maxY : 0
    const shift = (p: Point): Point => ({ x: clamp(p.x + shiftX), y: clamp(p.y + shiftY) })
    return {
      ...mark,
      x: clamp(minX + shiftX),
      y: clamp(minY + shiftY),
      w: Math.max(0.015, Math.min(1, maxX - minX)),
      h: Math.max(0.015, Math.min(1, maxY - minY)),
      strokes: strokes?.map(s => s.map(shift)),
      points: points?.map(shift),
    }
  }
  return { ...mark, rotation: normalizeAngle((mark.rotation ?? 0) + deltaDeg) }
}

/** Returns the top-most mark hit by a normalized visual point, or null. */
export function hitTestMark(marks: readonly Mark[], pt: Point, pad = 0.012, pageW = 612, pageH = 792): Mark | null {
  for (let i = marks.length - 1; i >= 0; i--) {
    const mark = marks[i]
    if (isLineLike(mark.type) && mark.points?.length === 2) {
      if (pointToSegmentDist(pt, mark.points[0], mark.points[1]) <= Math.max(pad, 0.018)) return mark
      continue
    }
    if (mark.type === 'draw' && mark.strokes?.length) {
      for (const stroke of mark.strokes) {
        if (stroke.length === 1 && Math.hypot(pt.x - stroke[0].x, pt.y - stroke[0].y) <= pad * 1.5) return mark
        for (let j = 1; j < stroke.length; j++) {
          if (pointToSegmentDist(pt, stroke[j - 1], stroke[j]) <= Math.max(pad, 0.016)) return mark
        }
      }
      continue
    }
    const b = markBounds(mark)
    let testPt = pt
    if (mark.rotation) {
      const cx = (b.x + b.w / 2) * pageW
      const cy = (b.y + b.h / 2) * pageH
      const inv = (-mark.rotation * Math.PI) / 180
      const dx = pt.x * pageW - cx, dy = pt.y * pageH - cy
      testPt = {
        x: (cx + dx * Math.cos(inv) - dy * Math.sin(inv)) / pageW,
        y: (cy + dx * Math.sin(inv) + dy * Math.cos(inv)) / pageH,
      }
    }
    if (testPt.x >= b.x - pad && testPt.x <= b.x + b.w + pad && testPt.y >= b.y - pad && testPt.y <= b.y + b.h + pad) return mark
  }
  return null
}

/** Rotates a mark's position/geometry clockwise by 90° so marks stay aligned when the page turns. */
export function rotateMarkClockwise90(mark: Mark, oldPageW = 612, oldPageH = 792): Mark {
  const rotPt = (p: Point): Point => ({ x: clamp(1 - p.y), y: clamp(p.x) })
  const b = markBounds(mark)
  const next: Mark = {
    ...mark,
    x: clamp(1 - b.y - b.h),
    y: clamp(b.x),
    w: b.h,
    h: b.w,
  }
  if (mark.type === 'text' || (isImageLike(mark.type) && mark.imageData)) {
    const newW = Math.max(1, oldPageH)
    const newH = Math.max(1, oldPageW)
    const cx = clamp(1 - (b.y + b.h / 2))
    const cy = clamp(b.x + b.w / 2)
    next.w = clamp((b.w * oldPageW) / newW, 0.02, 1)
    next.h = clamp((b.h * oldPageH) / newH, 0.02, 1)
    next.x = clamp(cx - next.w / 2, 0, Math.max(0, 1 - next.w))
    next.y = clamp(cy - next.h / 2, 0, Math.max(0, 1 - next.h))
    next.rotation = normalizeAngle((mark.rotation ?? 0) + 90)
  }
  if (mark.points?.length) next.points = mark.points.map(rotPt)
  if (mark.strokes?.length) next.strokes = mark.strokes.map(s => s.map(rotPt))
  return next
}

/** Computes a sensible normalized visual rect centered at `center` for placing an image/signature. */
export function placementRect(
  center: Point,
  ratio: number,
  pageW: number,
  pageH: number,
  targetWidthFraction = 0.24,
  maxHeightFraction = 0.14,
): Rect {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 2.6
  let wPt = pageW * targetWidthFraction
  let hPt = wPt / safeRatio
  if (hPt > pageH * maxHeightFraction) {
    hPt = pageH * maxHeightFraction
    wPt = hPt * safeRatio
  }
  const w = clamp(wPt / Math.max(1, pageW), 0.04, 0.9)
  const h = clamp(hPt / Math.max(1, pageH), 0.025, 0.9)
  return {
    x: clamp(center.x - w / 2, 0, 1 - w),
    y: clamp(center.y - h / 2, 0, 1 - h),
    w,
    h,
  }
}

/** Maps a pointer client position into normalized visual page coords [0..1]. */
export function pointFromClient(element: DOMRect, clientX: number, clientY: number): Point {
  return {
    x: clamp((clientX - element.left) / Math.max(1, element.width)),
    y: clamp((clientY - element.top) / Math.max(1, element.height)),
  }
}

export function reorderArray<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items]
  const next = items.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function formatSignatureDate(format: 'iso' | 'dmy' | 'mdy' | 'long', now = new Date()): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  if (format === 'dmy') return `${dd}/${mm}/${yyyy}`
  if (format === 'mdy') return `${mm}/${dd}/${yyyy}`
  if (format === 'long') {
    return now.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  }
  return `${yyyy}-${mm}-${dd}`
}

/** Parses 1-based page list ("all", "1, 3-5", "odd", "even") into 0-based indices. */
export function parseTargetPageIndices(spec: string, total: number): number[] {
  const clean = spec.trim().toLowerCase()
  if (!clean || clean === 'all') return Array.from({ length: total }, (_, i) => i)
  if (clean === 'odd') return Array.from({ length: total }, (_, i) => i).filter(i => i % 2 === 0)
  if (clean === 'even') return Array.from({ length: total }, (_, i) => i).filter(i => i % 2 === 1)
  if (clean === 'first') return total > 0 ? [0] : []
  if (clean === 'last') return total > 0 ? [total - 1] : []
  const seen = new Set<number>()
  for (const part of clean.split(',').map(s => s.trim()).filter(Boolean)) {
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!match) throw new Error(`Invalid page selection "${part}". Use numbers or ranges like 1, 3-5.`)
    const start = Number(match[1])
    const end = match[2] ? Number(match[2]) : start
    if (start < 1 || end < 1 || start > total || end > total) throw new Error(`Pages must be between 1 and ${total}.`)
    const step = start <= end ? 1 : -1
    for (let p = start; step > 0 ? p <= end : p >= end; p += step) seen.add(p - 1)
  }
  return [...seen].sort((a, b) => a - b)
}

/** Crops transparent/empty margins around drawn ink on a signature canvas. */
export function cropCanvasInk(canvas: HTMLCanvasElement, padding = 10): { dataUrl: string; ratio: number } {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not read signature drawing.')
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let minX = width, minY = height, maxX = -1, maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) throw new Error('Draw your signature first.')
  const left = Math.max(0, minX - padding)
  const top = Math.max(0, minY - padding)
  const right = Math.min(width, maxX + 1 + padding)
  const bottom = Math.min(height, maxY + 1 + padding)
  const cut = document.createElement('canvas')
  cut.width = Math.max(1, right - left)
  cut.height = Math.max(1, bottom - top)
  const cutCtx = cut.getContext('2d')!
  cutCtx.drawImage(canvas, left, top, cut.width, cut.height, 0, 0, cut.width, cut.height)
  const dataUrl = cut.toDataURL('image/png')
  const ratio = cut.width / cut.height
  cut.width = cut.height = 0
  return { dataUrl, ratio }
}

/** Renders a typed signature in one of the curated local font styles as a transparent PNG. */
export function renderTypedSignature(text: string, styleId: SignatureStyle, color = '#152b84'): { dataUrl: string; ratio: number } {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('Type your name or initials first.')
  const style = SIGNATURE_STYLES.find(s => s.id === styleId) ?? SIGNATURE_STYLES[0]
  const fontSize = 112
  const font = `${style.italic ? 'italic ' : ''}${style.weight ?? 400} ${fontSize}px ${style.fontCss}`
  const measure = document.createElement('canvas').getContext('2d')
  if (!measure) throw new Error('Canvas is unavailable in this browser.')
  measure.font = font
  const metrics = measure.measureText(trimmed)
  const padX = 28
  const padY = 22
  const w = Math.max(80, Math.ceil(metrics.width + padX * 2))
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontSize * 0.85)
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontSize * 0.3)
  const h = Math.max(48, ascent + descent + padY * 2)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.font = font
  ctx.fillStyle = color
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(trimmed, padX, padY + ascent)
  try {
    return cropCanvasInk(canvas, 12)
  } finally {
    canvas.width = canvas.height = 0
  }
}

/** Removes light/white paper background from an uploaded signature photo so ink blends cleanly. */
export function removeLightBackground(image: HTMLImageElement, threshold = 215): { dataUrl: string; ratio: number } {
  const maxSide = 1200
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
  const w = Math.max(1, Math.round(image.naturalWidth * scale))
  const h = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, w, h)
  const frame = ctx.getImageData(0, 0, w, h)
  const pixels = frame.data
  const softStart = Math.max(0, threshold - 45)
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3]
    if (a < 8) continue
    const lum = 0.299 * r + 0.587 * g + 0.114 * b
    if (lum >= threshold) {
      pixels[i + 3] = 0
    } else if (lum > softStart) {
      const factor = (threshold - lum) / Math.max(1, threshold - softStart)
      pixels[i + 3] = Math.round(a * factor)
    }
  }
  ctx.putImageData(frame, 0, 0)
  try {
    return cropCanvasInk(canvas, 8)
  } catch {
    // Fallback if threshold cleared all pixels
    ctx.drawImage(image, 0, 0, w, h)
    const fallback = { dataUrl: canvas.toDataURL('image/png'), ratio: w / h }
    canvas.width = canvas.height = 0
    return fallback
  } finally {
    canvas.width = canvas.height = 0
  }
}

export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; isPng: boolean } {
  const [header, base64] = dataUrl.split(',')
  if (!base64) throw new Error('Invalid image data.')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return { bytes, isPng: /image\/png/i.test(header) }
}

export function wrapCanvasLines(
  measure: (text: string) => number,
  text: string,
  maxWidth: number,
): string[] {
  const safeMax = Math.max(8, maxWidth)
  const out: string[] = []
  for (const rawLine of text.split(/\r\n?|\n/)) {
    if (!rawLine) { out.push(''); continue }
    let current = ''
    for (const token of rawLine.match(/ +|[^ ]+/g) ?? []) {
      if (!current) {
        if (measure(token) <= safeMax || token[0] === ' ') { current = token; continue }
        for (const char of Array.from(token)) {
          if (current && measure(current + char) > safeMax) { out.push(current); current = char }
          else current += char
        }
        continue
      }
      if (measure(current + token) <= safeMax) { current += token; continue }
      out.push(current.trimEnd())
      if (token[0] === ' ') { current = ''; continue }
      if (measure(token) <= safeMax) { current = token; continue }
      current = ''
      for (const char of Array.from(token)) {
        if (current && measure(current + char) > safeMax) { out.push(current); current = char }
        else current += char
      }
    }
    out.push(current)
  }
  return out.length ? out : ['']
}

/** Shared image loader cache used by both preview rendering and export. */
const imageCache = new Map<string, HTMLImageElement>()

export function getCachedImage(data: string): HTMLImageElement | undefined {
  const cached = imageCache.get(data)
  return cached?.complete && cached.naturalWidth > 0 ? cached : undefined
}

export function loadImageCached(data: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(data)
  if (existing?.complete && existing.naturalWidth > 0) return Promise.resolve(existing)
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve(existing), { once: true })
      existing.addEventListener('error', () => reject(new Error('Could not load the selected image.')), { once: true })
    })
  }
  const img = new Image()
  imageCache.set(data, img)
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(img)
    img.onerror = () => {
      imageCache.delete(data)
      reject(new Error('Could not load the selected image.'))
    }
    img.src = data
  })
}

/** Draws all marks onto a 2D canvas positioned in visual page pixels (width × height). */
export function drawMarksOnCanvas(
  ctx: CanvasRenderingContext2D,
  marks: readonly Mark[],
  cssWidth: number,
  cssHeight: number,
  /** Scale factor mapping PDF points to CSS pixels (cssWidth / pageWidthPt). */
  pxPerPt: number,
  clear = true,
  onImageLoaded?: () => void,
) {
  if (clear) ctx.clearRect(0, 0, cssWidth, cssHeight)
  for (const mark of marks) {
    const alpha = clamp(mark.opacity ?? 1)
    ctx.save()
    ctx.globalAlpha = alpha
    const rotDeg = mark.rotation ?? 0
    if (rotDeg && !mark.strokes?.length && !isLineLike(mark.type)) {
      const b = markBounds(mark)
      const cx = (b.x + b.w / 2) * cssWidth
      const cy = (b.y + b.h / 2) * cssHeight
      ctx.translate(cx, cy)
      ctx.rotate((rotDeg * Math.PI) / 180)
      ctx.translate(-cx, -cy)
    }

    if (isImageLike(mark.type) && mark.imageData) {
      const img = getCachedImage(mark.imageData)
      if (!img) {
        void loadImageCached(mark.imageData).then(() => onImageLoaded?.()).catch(() => undefined)
        ctx.restore()
        continue
      }
      ctx.drawImage(img, mark.x * cssWidth, mark.y * cssHeight, mark.w * cssWidth, mark.h * cssHeight)
      ctx.restore()
      continue
    }

    if (mark.type === 'text') {
      const boxX = mark.x * cssWidth
      const boxY = mark.y * cssHeight
      const boxW = Math.max(12, mark.w * cssWidth)
      const boxH = Math.max(12, mark.h * cssHeight)
      if (mark.bgColor) {
        ctx.fillStyle = mark.bgColor
        ctx.fillRect(boxX, boxY, boxW, boxH)
      }
      const sizePx = Math.max(6, (mark.fontSize ?? 14) * pxPerPt)
      const lh = sizePx * (mark.lineHeight ?? 1.28)
      const family = mark.fontFamily ?? 'sans'
      const weight = mark.bold ? 700 : 400
      const italic = mark.italic ? 'italic ' : ''
      ctx.font = `${italic}${weight} ${sizePx}px ${FONT_CSS[family]}`
      ctx.fillStyle = mark.color ?? '#14161a'
      ctx.textBaseline = 'alphabetic'
      const pad = Math.max(2, 3 * pxPerPt)
      const lines = wrapCanvasLines(s => ctx.measureText(s).width, mark.text ?? '', boxW - pad * 2)
      const align = mark.align ?? 'left'
      lines.forEach((line, i) => {
        const tw = ctx.measureText(line).width
        let tx = boxX + pad
        if (align === 'center') tx = boxX + (boxW - tw) / 2
        else if (align === 'right') tx = boxX + boxW - pad - tw
        const baseline = boxY + pad + sizePx * 0.88 + i * lh
        ctx.fillText(line, tx, baseline)
        if (mark.underline && line) {
          ctx.fillRect(tx, baseline + Math.max(1, sizePx * 0.1), tw, Math.max(1, sizePx * 0.065))
        }
        if (mark.strike && line) {
          ctx.fillRect(tx, baseline - sizePx * 0.28, tw, Math.max(1, sizePx * 0.065))
        }
      })
      ctx.restore()
      continue
    }

    if (mark.type === 'note') {
      const b = markBounds(mark)
      const x = b.x * cssWidth, y = b.y * cssHeight
      const size = Math.max(20, Math.min(34, 24 * pxPerPt))
      ctx.fillStyle = mark.color ?? '#ffc93d'
      ctx.strokeStyle = '#14161a'
      ctx.lineWidth = Math.max(1.2, 1.3 * pxPerPt)
      ctx.beginPath()
      ctx.roundRect(x, y, size, size * 0.9, 4)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#14161a'
      ctx.fillRect(x + size * 0.22, y + size * 0.26, size * 0.56, Math.max(1.4, size * 0.08))
      ctx.fillRect(x + size * 0.22, y + size * 0.45, size * 0.44, Math.max(1.4, size * 0.08))
      ctx.fillRect(x + size * 0.22, y + size * 0.64, size * 0.5, Math.max(1.4, size * 0.08))
      ctx.restore()
      continue
    }

    if (mark.type === 'draw' || (mark.type === 'signature' && !mark.imageData)) {
      const strokes = mark.strokes ?? (mark.points ? [mark.points] : [])
      ctx.strokeStyle = mark.color ?? (mark.type === 'signature' ? '#152b84' : '#1746d1')
      ctx.lineWidth = Math.max(1.2, (mark.strokeWidth ?? 2.4) * pxPerPt)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const stroke of strokes) {
        if (stroke.length < 1) continue
        ctx.beginPath()
        stroke.forEach((pt, idx) => {
          const px = pt.x * cssWidth, py = pt.y * cssHeight
          if (idx === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        })
        if (stroke.length === 1) ctx.lineTo(stroke[0].x * cssWidth + 0.5, stroke[0].y * cssHeight + 0.5)
        ctx.stroke()
      }
      ctx.restore()
      continue
    }

    if (isLineLike(mark.type) && mark.points?.length === 2) {
      const [a, b] = mark.points
      const x1 = a.x * cssWidth, y1 = a.y * cssHeight
      const x2 = b.x * cssWidth, y2 = b.y * cssHeight
      const sw = Math.max(1.2, (mark.strokeWidth ?? 2.2) * pxPerPt)
      ctx.strokeStyle = mark.color ?? '#1746d1'
      ctx.fillStyle = mark.color ?? '#1746d1'
      ctx.lineWidth = sw
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      if (mark.type === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1)
        const head = Math.max(8, sw * 4.2)
        ctx.beginPath()
        ctx.moveTo(x2, y2)
        ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6))
        ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6))
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
      continue
    }

    const x = mark.x * cssWidth, y = mark.y * cssHeight
    const w = mark.w * cssWidth, h = mark.h * cssHeight
    if (mark.type === 'redact') {
      ctx.globalAlpha = 1
      ctx.fillStyle = '#000000'
      ctx.fillRect(x, y, w, h)
    } else if (mark.type === 'whiteout') {
      ctx.fillStyle = mark.fillColor ?? '#ffffff'
      ctx.fillRect(x, y, w, h)
    } else if (mark.type === 'highlight') {
      ctx.globalAlpha = mark.opacity ?? 0.36
      ctx.fillStyle = mark.color ?? '#ffdc20'
      ctx.fillRect(x, y, w, h)
    } else if (mark.type === 'underline') {
      ctx.strokeStyle = mark.color ?? '#1746d1'
      ctx.lineWidth = Math.max(1.5, (mark.strokeWidth ?? 2) * pxPerPt)
      ctx.beginPath()
      ctx.moveTo(x, y + h)
      ctx.lineTo(x + w, y + h)
      ctx.stroke()
    } else if (mark.type === 'strike') {
      ctx.strokeStyle = mark.color ?? '#c0281a'
      ctx.lineWidth = Math.max(1.5, (mark.strokeWidth ?? 2) * pxPerPt)
      ctx.beginPath()
      ctx.moveTo(x, y + h / 2)
      ctx.lineTo(x + w, y + h / 2)
      ctx.stroke()
    } else if (mark.type === 'rectangle') {
      if (mark.fillColor && mark.fillColor !== 'transparent') {
        ctx.fillStyle = mark.fillColor
        ctx.fillRect(x, y, w, h)
      }
      ctx.strokeStyle = mark.color ?? '#1746d1'
      ctx.lineWidth = Math.max(1.2, (mark.strokeWidth ?? 2) * pxPerPt)
      ctx.strokeRect(x, y, w, h)
    } else if (mark.type === 'ellipse') {
      ctx.beginPath()
      ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2)
      if (mark.fillColor && mark.fillColor !== 'transparent') {
        ctx.fillStyle = mark.fillColor
        ctx.fill()
      }
      ctx.strokeStyle = mark.color ?? '#1746d1'
      ctx.lineWidth = Math.max(1.2, (mark.strokeWidth ?? 2) * pxPerPt)
      ctx.stroke()
    }
    ctx.restore()
  }
}

/** Detaches shared content lists & resource dicts before drawing onto a copied page. */
function detachPage(page: PDFPage) {
  const contents = page.node.Contents()
  if (contents instanceof PDFArray) page.node.set(PDFName.Contents, contents.clone())
  const resources = page.node.Resources()?.clone()
  if (!resources) return
  for (const key of [PDFName.Font, PDFName.XObject, PDFName.ExtGState]) {
    const entry = resources.lookupMaybe(key, PDFDict)
    if (entry) resources.set(key, entry.clone())
  }
  page.node.set(PDFName.Resources, resources)
}

async function renderScriptTextPng(doc: PDFDocument, text: string, sizePt: number, bold: boolean, italic: boolean, colorHex: string): Promise<{ image: PDFImage; width: number; height: number } | null> {
  if (typeof document === 'undefined' || !text.trim()) return null
  const scale = 3
  const fontCss = `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${sizePt * scale}px ${FONT_CSS.script}`
  const canvas = document.createElement('canvas')
  const probe = canvas.getContext('2d')
  if (!probe) return null
  probe.font = fontCss
  const w = Math.max(2, Math.ceil(probe.measureText(text).width + 6))
  const ascent = sizePt * 1.15 * scale
  const descent = sizePt * 0.4 * scale
  canvas.width = w
  canvas.height = Math.max(2, Math.ceil(ascent + descent))
  const ctx = canvas.getContext('2d')!
  ctx.font = fontCss
  ctx.fillStyle = colorHex
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(text, 2, ascent)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  const width = canvas.width / scale
  const height = canvas.height / scale
  canvas.width = canvas.height = 0
  if (!blob) return null
  return { image: await doc.embedPng(await blob.arrayBuffer()), width, height }
}

/** Draws vector marks straight onto a pdf-lib page, preserving selectable source text. */
async function drawMarksVectorOnPage(
  out: PDFDocument,
  page: PDFPage,
  marks: readonly Mark[],
  rotation: Angle,
  painter: TextPainter,
  serifFonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont },
  embeddedImages: Map<string, PDFImage>,
) {
  if (!marks.length) return
  detachPage(page)
  const box = page.getCropBox()
  const [visW, visH] = dimensions(box, rotation)
  const ptRect = (left: number, top: number, w: number, h: number, markRotDeg = 0) => {
    if (!markRotDeg) {
      return {
        ...toPdf(box, rotation, left, top + h),
        width: w,
        height: h,
        rotate: degrees(rotation),
      }
    }
    const cx = left + w / 2, cy = top + h / 2
    const bl = visualRotatedPoint(cx, cy, -w / 2, h / 2, (markRotDeg * Math.PI) / 180)
    return {
      ...toPdf(box, rotation, bl.left, bl.top),
      width: w,
      height: h,
      rotate: degrees(rotation - markRotDeg),
    }
  }

  for (const mark of marks) {
    const opacity = clamp(mark.opacity ?? 1)
    const markRot = mark.rotation ?? 0

    if (isImageLike(mark.type) && mark.imageData) {
      let image = embeddedImages.get(mark.imageData)
      if (!image) {
        const { bytes, isPng } = dataUrlToBytes(mark.imageData)
        image = isPng ? await out.embedPng(bytes) : await out.embedJpg(bytes)
        embeddedImages.set(mark.imageData, image)
      }
      const r = ptRect(mark.x * visW, mark.y * visH, mark.w * visW, mark.h * visH, markRot)
      page.drawImage(image, { ...r, opacity })
      continue
    }

    if (mark.type === 'text') {
      const boxX = mark.x * visW, boxY = mark.y * visH
      const boxW = Math.max(8, mark.w * visW), boxH = Math.max(8, mark.h * visH)
      const cx = boxX + boxW / 2, cy = boxY + boxH / 2
      const theta = (markRot * Math.PI) / 180
      const ptLocal = (left: number, top: number) => markRot ? visualRotatedPoint(cx, cy, left - cx, top - cy, theta) : { left, top }
      if (mark.bgColor) {
        page.drawRectangle({ ...ptRect(boxX, boxY, boxW, boxH, markRot), color: hexToPdfRgb(mark.bgColor, [1, 1, 1]), opacity })
      }
      const size = Math.max(6, mark.fontSize ?? 14)
      const lh = size * (mark.lineHeight ?? 1.28)
      const family = mark.fontFamily ?? 'sans'
      const bold = Boolean(mark.bold)
      const italic = Boolean(mark.italic)
      const colorHex = mark.color ?? '#14161a'
      const color = hexToPdfRgb(colorHex)
      const pad = 3
      const serifFont = bold && italic ? serifFonts.boldItalic : bold ? serifFonts.bold : italic ? serifFonts.italic : serifFonts.regular
      const style = { size, bold, italic, mono: family === 'mono' }
      const measure = (s: string) => {
        if (family === 'serif') {
          try { return serifFont.widthOfTextAtSize(cleanText(s), size) } catch { return painter.width(cleanText(s), style) }
        }
        return painter.width(cleanText(s), style)
      }
      const lines = wrapCanvasLines(measure, mark.text ?? '', boxW - pad * 2)
      const align = mark.align ?? 'left'
      for (let i = 0; i < lines.length; i++) {
        const line = cleanText(lines[i])
        if (!line) continue
        const tw = measure(line)
        let tx = boxX + pad
        if (align === 'center') tx = boxX + (boxW - tw) / 2
        else if (align === 'right') tx = boxX + boxW - pad - tw
        const baselineTop = boxY + pad + size * 0.88 + i * lh
        const originVis = ptLocal(tx, baselineTop)
        const origin = toPdf(box, rotation, originVis.left, originVis.top)
        const textRot = rotation - markRot
        if (family === 'script') {
          const pic = await renderScriptTextPng(out, line, size, bold, italic, colorHex)
          if (pic) {
            const pVis = ptLocal(tx, baselineTop + size * 0.4)
            const p = toPdf(box, rotation, pVis.left, pVis.top)
            page.drawImage(pic.image, { x: p.x, y: p.y, width: pic.width, height: pic.height, opacity, rotate: degrees(textRot) })
          } else {
            await painter.draw(page, line, { ...style, italic: true, x: origin.x, y: origin.y, color, opacity, rotate: textRot })
          }
        } else if (family === 'serif') {
          let drew = false
          try {
            serifFont.encodeText(line)
            page.drawText(line, { x: origin.x, y: origin.y, size, font: serifFont, color, opacity, rotate: degrees(textRot) })
            drew = true
          } catch { /* fall back to TextPainter raster image */ }
          if (!drew) await painter.draw(page, line, { ...style, x: origin.x, y: origin.y, color, opacity, rotate: textRot })
        } else {
          await painter.draw(page, line, { ...style, x: origin.x, y: origin.y, color, opacity, rotate: textRot })
        }
        if (mark.underline) {
          const s = ptLocal(tx, baselineTop + Math.max(1, size * 0.1))
          const e = ptLocal(tx + tw, baselineTop + Math.max(1, size * 0.1))
          page.drawLine({
            start: toPdf(box, rotation, s.left, s.top),
            end: toPdf(box, rotation, e.left, e.top),
            thickness: Math.max(0.6, size * 0.065),
            color,
            opacity,
          })
        }
        if (mark.strike) {
          const s = ptLocal(tx, baselineTop - size * 0.28)
          const e = ptLocal(tx + tw, baselineTop - size * 0.28)
          page.drawLine({
            start: toPdf(box, rotation, s.left, s.top),
            end: toPdf(box, rotation, e.left, e.top),
            thickness: Math.max(0.6, size * 0.065),
            color,
            opacity,
          })
        }
      }
      continue
    }

    if (mark.type === 'note') {
      const b = markBounds(mark)
      const size = 24
      const left = b.x * visW, top = b.y * visH
      const r = ptRect(left, top, size, size * 0.9)
      page.drawRectangle({
        ...r,
        color: hexToPdfRgb(mark.color, [1, 0.79, 0.24]),
        borderColor: rgb(0.08, 0.09, 0.1),
        borderWidth: 1,
        opacity,
      })
      for (const [fy, fw] of [[0.26, 0.56], [0.46, 0.44], [0.66, 0.5]] as const) {
        page.drawLine({
          start: toPdf(box, rotation, left + size * 0.22, top + size * 0.9 * fy),
          end: toPdf(box, rotation, left + size * (0.22 + fw), top + size * 0.9 * fy),
          thickness: 1.4,
          color: rgb(0.08, 0.09, 0.1),
          opacity,
        })
      }
      if (mark.text?.trim()) {
        const p1 = toPdf(box, rotation, left, top + size * 0.9)
        const p2 = toPdf(box, rotation, left + size, top)
        const annot = out.context.obj({
          Type: 'Annot',
          Subtype: 'Text',
          Rect: [Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.max(p1.x, p2.x), Math.max(p1.y, p2.y)],
          Contents: mark.text.trim(),
          Name: 'Comment',
          Open: false,
          F: 4,
          CA: opacity,
          C: hexToRgbValues(mark.color, [1, 0.79, 0.24]),
        })
        const ref = out.context.register(annot)
        const existing = page.node.Annots()
        if (existing) existing.push(ref)
        else page.node.set(PDFName.of('Annots'), out.context.obj([ref]))
      }
      continue
    }

    if (mark.type === 'draw' || (mark.type === 'signature' && !mark.imageData)) {
      const strokes = mark.strokes ?? (mark.points ? [mark.points] : [])
      const color = hexToPdfRgb(mark.color ?? (mark.type === 'signature' ? '#152b84' : '#1746d1'))
      const thickness = Math.max(0.8, mark.strokeWidth ?? 2.4)
      for (const stroke of strokes) {
        if (stroke.length < 2) continue
        for (let i = 1; i < stroke.length; i++) {
          page.drawLine({
            start: toPdf(box, rotation, stroke[i - 1].x * visW, stroke[i - 1].y * visH),
            end: toPdf(box, rotation, stroke[i].x * visW, stroke[i].y * visH),
            thickness,
            color,
            opacity,
          })
        }
      }
      continue
    }

    if (isLineLike(mark.type) && mark.points?.length === 2) {
      const [a, b] = mark.points
      const x1 = a.x * visW, y1 = a.y * visH, x2 = b.x * visW, y2 = b.y * visH
      const color = hexToPdfRgb(mark.color, [0.09, 0.27, 0.82])
      const thickness = Math.max(0.8, mark.strokeWidth ?? 2.2)
      page.drawLine({
        start: toPdf(box, rotation, x1, y1),
        end: toPdf(box, rotation, x2, y2),
        thickness,
        color,
        opacity,
      })
      if (mark.type === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1)
        const head = Math.max(8, thickness * 4.2)
        const leftWing = { x: x2 - head * Math.cos(ang - Math.PI / 6), y: y2 - head * Math.sin(ang - Math.PI / 6) }
        const rightWing = { x: x2 - head * Math.cos(ang + Math.PI / 6), y: y2 - head * Math.sin(ang + Math.PI / 6) }
        page.drawLine({ start: toPdf(box, rotation, x2, y2), end: toPdf(box, rotation, leftWing.x, leftWing.y), thickness, color, opacity })
        page.drawLine({ start: toPdf(box, rotation, x2, y2), end: toPdf(box, rotation, rightWing.x, rightWing.y), thickness, color, opacity })
      }
      continue
    }

    const left = mark.x * visW, top = mark.y * visH
    const w = mark.w * visW, h = mark.h * visH
    if (mark.type === 'whiteout') {
      page.drawRectangle({ ...ptRect(left, top, w, h), color: hexToPdfRgb(mark.fillColor, [1, 1, 1]), opacity })
    } else if (mark.type === 'highlight') {
      page.drawRectangle({ ...ptRect(left, top, w, h), color: hexToPdfRgb(mark.color, [1, 0.86, 0.13]), opacity: mark.opacity ?? 0.36 })
    } else if (mark.type === 'underline') {
      page.drawLine({
        start: toPdf(box, rotation, left, top + h),
        end: toPdf(box, rotation, left + w, top + h),
        thickness: Math.max(1, mark.strokeWidth ?? 2),
        color: hexToPdfRgb(mark.color, [0.09, 0.27, 0.82]),
        opacity,
      })
    } else if (mark.type === 'strike') {
      page.drawLine({
        start: toPdf(box, rotation, left, top + h / 2),
        end: toPdf(box, rotation, left + w, top + h / 2),
        thickness: Math.max(1, mark.strokeWidth ?? 2),
        color: hexToPdfRgb(mark.color, [0.75, 0.16, 0.1]),
        opacity,
      })
    } else if (mark.type === 'rectangle') {
      page.drawRectangle({
        ...ptRect(left, top, w, h),
        borderColor: hexToPdfRgb(mark.color, [0.09, 0.27, 0.82]),
        borderWidth: Math.max(0.8, mark.strokeWidth ?? 2),
        borderOpacity: opacity,
        color: mark.fillColor && mark.fillColor !== 'transparent' ? hexToPdfRgb(mark.fillColor) : undefined,
        opacity: mark.fillColor && mark.fillColor !== 'transparent' ? opacity : undefined,
      })
    } else if (mark.type === 'ellipse') {
      const center = toPdf(box, rotation, left + w / 2, top + h / 2)
      const swapped = rotation === 90 || rotation === 270
      page.drawEllipse({
        x: center.x,
        y: center.y,
        xScale: (swapped ? h : w) / 2,
        yScale: (swapped ? w : h) / 2,
        borderColor: hexToPdfRgb(mark.color, [0.09, 0.27, 0.82]),
        borderWidth: Math.max(0.8, mark.strokeWidth ?? 2),
        borderOpacity: opacity,
        color: mark.fillColor && mark.fillColor !== 'transparent' ? hexToPdfRgb(mark.fillColor) : undefined,
        opacity: mark.fillColor && mark.fillColor !== 'transparent' ? opacity : undefined,
      })
    }
  }
  // Suppress unused warning on PDFNumber in case future annotation types need it.
  void PDFNumber
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => canvas.toBlob(async blob => {
    if (!blob) { reject(new Error('Could not prepare the flattened page image.')); return }
    resolve(new Uint8Array(await blob.arrayBuffer()))
  }, 'image/png'))
}

/**
 * Exports the edited document:
 * - Unredacted PDFs keep their original crisp vector text, links & geometry;
 *   signatures, rich text, highlights, shapes, ink & notes are added directly
 *   as vector objects / embedded images!
 * - Any source PDF that contains at least one `redact` mark has every single
 *   one of its pages rebuilt as a flattened image with metadata stripped so
 *   zero hidden or selectable content can survive.
 */
export async function exportEditedPdf({
  sources,
  pages,
  marks,
  formValues,
  fileName = 'edited-document.pdf',
  producer = 'Paperclip PDF Studio',
}: PdfEditorOptions): Promise<{ file: File; redactedCount: number; vectorEditedCount: number }> {
  if (!pages.length) throw new Error('Add a PDF page before exporting.')
  const out = await PDFDocument.create()
  const formTasks: ReturnType<typeof openPdf>[] = []
  try {
    const pdfSources = new Map<number, PDFDocument>()
    const renderedSources = new Map<number, PDFDocumentProxy>()
    const usedSourceIds = new Set(pages.map(p => p.source))

    for (const source of sources.filter(item => usedSourceIds.has(item.id))) {
      if (source.form.unsupported.length) {
        throw new Error(`Cannot export ${source.file.name}: unsupported form fields (${source.form.unsupported.join(', ')}).`)
      }
      const sourcePdf = await PDFDocument.load(new Uint8Array(await source.file.arrayBuffer()), { updateMetadata: false })
      if (source.form.fields.length) {
        flattenPdfForm(sourcePdf, source.form.fields, formValues[source.id] ?? {})
        const updated = await sourcePdf.save()
        const task = openPdf(updated)
        formTasks.push(task)
        renderedSources.set(source.id, await task.promise)
      }
      pdfSources.set(source.id, sourcePdf)
    }

    const redactedSources = new Set(
      pages.filter(p => (marks[p.id] ?? []).some(m => m.type === 'redact')).map(p => p.source),
    )
    const copier = new PageCopier(out)
    const copiedVector = new Map<number, PDFPage>()
    for (const [id, sourcePdf] of pdfSources) {
      if (redactedSources.has(id)) continue
      const matching = pages.filter(p => p.source === id)
      if (!matching.length) continue
      const copied = await copier.copy(sourcePdf, matching.map(p => p.index))
      matching.forEach((entry, i) => copiedVector.set(entry.id, copied[i]))
    }

    const painter = await TextPainter.create(out)
    const serifFonts = {
      regular: await out.embedFont(StandardFonts.TimesRoman),
      bold: await out.embedFont(StandardFonts.TimesRomanBold),
      italic: await out.embedFont(StandardFonts.TimesRomanItalic),
      boldItalic: await out.embedFont(StandardFonts.TimesRomanBoldItalic),
    }
    const embeddedImages = new Map<string, PDFImage>()

    let redactedCount = 0
    let vectorEditedCount = 0

    for (const entry of pages) {
      const source = sources.find(s => s.id === entry.source)
      if (!source) throw new Error('A source PDF is no longer available.')
      const pageMarks = marks[entry.id] ?? []
      await Promise.all(pageMarks.filter(m => m.imageData).map(m => loadImageCached(m.imageData!)))

      const vectorPage = copiedVector.get(entry.id)
      if (vectorPage) {
        const finalRotation = angle(vectorPage.getRotation().angle + entry.rotation)
        vectorPage.setRotation(degrees(finalRotation))
        out.addPage(vectorPage)
        if (pageMarks.length) {
          await drawMarksVectorOnPage(out, vectorPage, pageMarks, finalRotation, painter, serifFonts, embeddedImages)
          vectorEditedCount++
        }
        continue
      }

      // Redacted source: rebuild EVERY page of that source as a clean raster image.
      const original = await (renderedSources.get(source.id) ?? source.doc).getPage(entry.index + 1)
      const rotation = angle(original.rotate + entry.rotation)
      const base = original.getViewport({ scale: 1, rotation })
      const scale = Math.min(2, 3000 / Math.max(base.width, base.height))
      const viewport = original.getViewport({ scale, rotation })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.ceil(viewport.width))
      canvas.height = Math.max(1, Math.ceil(viewport.height))
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) throw new Error('Could not render a redacted page.')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await original.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS }).promise
      drawMarksOnCanvas(ctx, pageMarks, canvas.width, canvas.height, scale, false)
      redactedCount++
      const image = await out.embedPng(await canvasToPngBytes(canvas))
      const outputPage = out.addPage([viewport.width / scale, viewport.height / scale])
      outputPage.drawImage(image, { x: 0, y: 0, width: outputPage.getWidth(), height: outputPage.getHeight() })
      canvas.width = canvas.height = 0
    }

    copier.relink()
    if (pdfSources.size === 1 && !redactedSources.size) keepDetails(out, [...pdfSources.values()][0])
    out.setProducer(producer)
    const bytes = await out.save()
    return {
      file: new File([new Uint8Array(bytes).buffer as ArrayBuffer], fileName, { type: 'application/pdf' }),
      redactedCount,
      vectorEditedCount,
    }
  } finally {
    await Promise.all(formTasks.map(task => task.destroy().catch(() => undefined)))
  }
}
