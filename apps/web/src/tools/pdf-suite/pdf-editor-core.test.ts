import { describe, expect, it } from 'vitest'
import {
  formatSignatureDate,
  hexToRgbValues,
  hitTestMark,
  markBounds,
  moveMark,
  normalizeRect,
  parseTargetPageIndices,
  placementRect,
  reorderArray,
  resizeMark,
  rotateMarkByAngle,
  rotateMarkClockwise90,
  wrapCanvasLines,
  type Mark,
} from './pdf-editor-core'

const baseSig = (overrides: Partial<Mark> = {}): Mark => ({
  id: 1,
  type: 'signature',
  x: 0.6,
  y: 0.75,
  w: 0.24,
  h: 0.08,
  imageData: 'data:image/png;base64,iVBORw0KGgo=',
  imageRatio: 3,
  ...overrides,
})

describe('pdf-editor-core geometry & helpers', () => {
  it('moves marks and clamps strictly within page bounds', () => {
    const moved = moveMark(baseSig(), 0.5, 0.5)
    expect(moved.x).toBeCloseTo(0.76, 5)
    expect(moved.y).toBeCloseTo(0.92, 5)
    const clampedNeg = moveMark(baseSig(), -2, -2)
    expect(clampedNeg.x).toBe(0)
    expect(clampedNeg.y).toBe(0)
  })

  it('moves freehand strokes and line endpoints together with mark bounds', () => {
    const line: Mark = {
      id: 2, type: 'arrow', x: 0.2, y: 0.2, w: 0.3, h: 0.1,
      points: [{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.3 }],
    }
    const moved = moveMark(line, 0.1, -0.05)
    expect(moved.points).toEqual([{ x: expect.closeTo(0.3, 5), y: expect.closeTo(0.15, 5) }, { x: expect.closeTo(0.6, 5), y: expect.closeTo(0.25, 5) }])
  })

  it('preserves aspect ratio when resizing image signatures from corners', () => {
    const pageAspect = 600 / 800
    const sig = baseSig({ w: 0.3, h: 0.075, imageRatio: 3 })
    const resized = resizeMark(sig, 'se', -0.1, -0.02, pageAspect)
    const visualRatio = (resized.w * 600) / (resized.h * 800)
    expect(visualRatio).toBeCloseTo(3, 2)
    expect(resized.w).toBeLessThan(sig.w)
  })

  it('allows resizing text boxes horizontally and vertically', () => {
    const text: Mark = { id: 3, type: 'text', x: 0.1, y: 0.2, w: 0.3, h: 0.05, text: 'Hello' }
    const wider = resizeMark(text, 'e', 0.15, 0)
    expect(wider.w).toBeCloseTo(0.45, 5)
    expect(wider.h).toBeCloseTo(0.05, 5)
    const taller = resizeMark(text, 'se', 0, 0.08)
    expect(taller.h).toBeCloseTo(0.13, 5)
  })

  it('hit-tests top-most mark accurately including lines and rectangles', () => {
    const rect: Mark = { id: 10, type: 'rectangle', x: 0.1, y: 0.1, w: 0.4, h: 0.4 }
    const sig = baseSig({ id: 11, x: 0.2, y: 0.2, w: 0.2, h: 0.1 })
    const arrow: Mark = { id: 12, type: 'arrow', x: 0.5, y: 0.5, w: 0.3, h: 0.3, points: [{ x: 0.5, y: 0.5 }, { x: 0.8, y: 0.8 }] }
    expect(hitTestMark([rect, sig, arrow], { x: 0.25, y: 0.25 })?.id).toBe(11)
    expect(hitTestMark([rect, sig, arrow], { x: 0.12, y: 0.12 })?.id).toBe(10)
    expect(hitTestMark([rect, sig, arrow], { x: 0.65, y: 0.65 })?.id).toBe(12)
    expect(hitTestMark([rect, sig, arrow], { x: 0.95, y: 0.05 })).toBeNull()
  })

  it('rotates marks clockwise 90° with the page while preserving physical size and rotation angle', () => {
    const sig = baseSig({ x: 0.1, y: 0.1, w: 0.24, h: 0.08 })
    const rotated = rotateMarkClockwise90(sig, 600, 800)
    expect(rotated.rotation).toBe(90)
    // Physical width 0.24*600=144pt on new width 800 -> 0.18; height 0.08*800=64pt on new height 600 -> ~0.1067
    expect(rotated.w).toBeCloseTo(144 / 800, 3)
    expect(rotated.h).toBeCloseTo(64 / 600, 3)
    expect(rotated.x + rotated.w / 2).toBeCloseTo(0.86, 2)
    expect(rotated.y + rotated.h / 2).toBeCloseTo(0.22, 2)

    // Rotating a freehand drawing rotates its strokes cleanly around center
    const draw: Mark = {
      id: 5, type: 'draw', x: 0.2, y: 0.2, w: 0.2, h: 0.1,
      strokes: [[{ x: 0.2, y: 0.25 }, { x: 0.4, y: 0.25 }]],
    }
    const rotDraw = rotateMarkByAngle(draw, 90, 600, 600)
    expect(rotDraw.w).toBeCloseTo(0.015, 2)
    expect(rotDraw.h).toBeCloseTo(0.2, 2)

    // Arbitrary rotation updates rotation angle and keeps hit-testing accurate
    const turned = rotateMarkByAngle(sig, -90, 600, 800)
    expect(turned.rotation).toBe(-90)
    expect(hitTestMark([turned], { x: 0.22, y: 0.14 }, 0.01, 600, 800)?.id).toBe(1)

    const box: Mark = { id: 4, type: 'rectangle', x: 0.1, y: 0.2, w: 0.3, h: 0.1 }
    const rotBox = rotateMarkClockwise90(box)
    expect(rotBox.x).toBeCloseTo(0.7, 5)
    expect(rotBox.y).toBeCloseTo(0.1, 5)
    expect(rotBox.w).toBeCloseTo(0.1, 5)
    expect(rotBox.h).toBeCloseTo(0.3, 5)
  })

  it('computes placement rects, page target ranges, wraps text, and parses colors', () => {
    const r = placementRect({ x: 0.98, y: 0.98 }, 3, 600, 800)
    expect(r.x + r.w).toBeLessThanOrEqual(1.0001)
    expect(r.y + r.h).toBeLessThanOrEqual(1.0001)
    expect(markBounds(baseSig()).w).toBeCloseTo(0.24, 5)
    expect(normalizeRect({ x: 0.7, y: 0.8 }, { x: 0.2, y: 0.3 })).toEqual({
      x: expect.closeTo(0.2, 5), y: expect.closeTo(0.3, 5), w: expect.closeTo(0.5, 5), h: expect.closeTo(0.5, 5),
    })

    expect(parseTargetPageIndices('all', 4)).toEqual([0, 1, 2, 3])
    expect(parseTargetPageIndices('odd', 5)).toEqual([0, 2, 4])
    expect(parseTargetPageIndices('even', 5)).toEqual([1, 3])
    expect(parseTargetPageIndices('first', 4)).toEqual([0])
    expect(parseTargetPageIndices('last', 4)).toEqual([3])
    expect(parseTargetPageIndices('4, 1-2', 4)).toEqual([0, 1, 3])
    expect(() => parseTargetPageIndices('9', 4)).toThrow(/between 1 and 4/)
    expect(() => parseTargetPageIndices('abc', 4)).toThrow(/Invalid page/)

    expect(reorderArray(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(hexToRgbValues('#fff')).toEqual([1, 1, 1])
    expect(hexToRgbValues('#000000')).toEqual([0, 0, 0])
    expect(wrapCanvasLines(s => s.length * 10, 'hello world test', 100)).toEqual(['hello', 'world test'])

    const date = new Date(2026, 11, 26)
    expect(formatSignatureDate('iso', date)).toBe('2026-12-26')
    expect(formatSignatureDate('dmy', date)).toBe('26/12/2026')
    expect(formatSignatureDate('mdy', date)).toBe('12/26/2026')
  })
})
