import { describe, expect, it } from 'vitest'
import {
  adjust, applyKernel, applyPixelFilter, backdropColor, cropToRatio, extractDominantColors, extractInk, imageDataToAscii, patternCss, pixelate,
  placeholderSvg, ratioLabel, removeColor, removeGreen, sharpen, simulateVision, spriteLayout, wrapPngAsIco, wrapPngsAsIco,
} from './image-suite-core'
import { defaultsFor, SPECS } from './specs'
import catalog from '../../tools.json'

describe('image-suite-core', () => {
  it('wraps PNG bytes in a valid ICO header', () => {
    const ico = wrapPngAsIco(new Uint8Array([1, 2, 3, 4]), 32, 32)
    expect(ico.length).toBe(26)
    expect(ico[2]).toBe(1)
    expect(ico[6]).toBe(32)
  })

  it('applies pixel inversion, extracts colors, and generates ASCII', () => {
    const px = new Uint8ClampedArray([10, 20, 30, 255, 250, 250, 250, 255])
    applyPixelFilter(px, 'invert-image')
    expect(px[0]).toBe(245)
    expect(extractDominantColors(px, 2).length).toBeGreaterThan(0)
    expect(imageDataToAscii(px, 2, 1)).toHaveLength(2)
  })

  it('uses zero-valued color components when tinting an image', () => {
    const white = new Uint8ClampedArray([255, 255, 255, 255])
    applyPixelFilter(white, 'colorize-image', 50, '#ff0000')
    expect([...white]).toEqual([255, 0, 0, 255])
  })

  it('counts all pixels when extracting colors from a small image', () => {
    const pixels = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 0, 255, 255,
      0, 0, 255, 255, 0, 0, 255, 255,
    ])
    expect(extractDominantColors(pixels, 2)).toEqual(['#0000ff', '#ff0000'])
  })
})

const solid = (w: number, h: number, paint: (x: number, y: number) => number[]) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4)
  return data
}
const at = (data: Uint8ClampedArray, w: number, x: number, y: number) => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 4)]

describe('image tools do what their names say', () => {
  it('has a definition or a dedicated component for every catalog entry', () => {
    const dedicated = ['image-upscaler', 'image-collage', 'screenshot-editor', 'image-redact', 'pdf-images', 'gif-maker', 'gif-frames', 'webcam-photo', 'image-compare']
    const ids = catalog.filter(tool => tool.engine === 'image-suite').map(tool => tool.id)
    expect(ids.filter(id => !SPECS[id] && !dedicated.includes(id))).toEqual([])
    for (const spec of Object.values(SPECS)) for (const control of spec.controls ?? []) expect(defaultsFor(spec)[control.key]).toBe(control.value)
  })
  it('writes one ICO directory entry per size with correct offsets', () => {
    const ico = wrapPngsAsIco([{ bytes: new Uint8Array([1, 2]), width: 16, height: 16 }, { bytes: new Uint8Array([3]), width: 256, height: 256 }]), view = new DataView(ico.buffer)
    expect([view.getUint16(4, true), ico[6], ico[22]]).toEqual([2, 16, 0])
    expect([view.getUint32(18, true), view.getUint32(34, true)]).toEqual([38, 40])
    expect([...ico.slice(38)]).toEqual([1, 2, 3])
  })
  it('maps duotone shadows and highlights to both colors', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
    applyPixelFilter(px, 'duotone-generator', 100, '#0000ff', '#ffff00')
    expect([...px]).toEqual([0, 0, 255, 255, 255, 255, 0, 255])
  })
  it('leaves pixels alone at neutral adjustments and matches CSS hue-rotate', () => {
    const px = new Uint8ClampedArray([12, 200, 99, 128])
    adjust(px, {}); expect([...px]).toEqual([12, 200, 99, 128])
    const red = new Uint8ClampedArray([255, 0, 0, 255]); adjust(red, { hue: 180 })
    expect([...red]).toEqual([0, 109, 109, 255])
  })
  it('detects horizontal and vertical edges without wrapping around rows', () => {
    const step = solid(6, 6, (x, y) => x >= 3 && y >= 3 ? [255, 255, 255, 255] : [0, 0, 0, 255])
    applyKernel(step, 6, 6, 'edge-detection', 100)
    expect(at(step, 6, 3, 5)[0]).toBeGreaterThan(200); expect(at(step, 6, 5, 3)[0]).toBeGreaterThan(200)
    expect(at(step, 6, 0, 3)[0]).toBe(0)
  })
  it('removes the actual backdrop color and keeps matching areas inside the subject', () => {
    const image = solid(7, 7, (x, y) => x > 0 && y > 0 && x < 6 && y < 6 && !(x === 3 && y === 3) ? [255, 0, 0, 255] : [30, 60, 200, 255])
    expect(backdropColor(image, 7, 7)).toEqual([30, 60, 200])
    const all = image.slice(); removeColor(all, 7, 7, [30, 60, 200], 5)
    expect([at(all, 7, 0, 0)[3], at(all, 7, 3, 3)[3], at(all, 7, 2, 2)[3]]).toEqual([0, 0, 255])
    removeColor(image, 7, 7, [30, 60, 200], 5, 0, true)
    expect([at(image, 7, 0, 0)[3], at(image, 7, 3, 3)[3]]).toEqual([0, 255])
  })
  it('keys green by strength and extracts ink', () => {
    const px = new Uint8ClampedArray([10, 220, 20, 255, 200, 60, 60, 255]); removeGreen(px, 60)
    expect([px[3], ...px.slice(4)]).toEqual([0, 200, 60, 60, 255])
    const sign = new Uint8ClampedArray([240, 240, 240, 255, 10, 10, 10, 255]); extractInk(sign, 150, [255, 0, 0])
    expect([sign[3], ...sign.slice(4)]).toEqual([0, 255, 0, 0, 255])
  })
  it('averages pixel blocks by alpha and sharpens without halos from clear pixels', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 0]); pixelate(px, 2, 1, 2)
    expect([...px.slice(0, 3)]).toEqual([255, 0, 0])
    const edge = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255, 0, 0, 0, 0]); sharpen(edge, 3, 1, 100)
    expect([...edge.slice(4, 8)]).toEqual([100, 100, 100, 255])
  })
  it('keeps neutral colors neutral when simulating color vision', () => {
    for (const type of ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia']) {
      const px = new Uint8ClampedArray([255, 255, 255, 255]); simulateVision(px, type)
      for (const c of px) expect(c).toBeGreaterThan(252)
    }
  })
  it('leaves transparent pixels blank in ASCII art', () => {
    expect(imageDataToAscii(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]), 2, 1)).toBe(' @')
    expect(imageDataToAscii(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]), 2, 1, true)).toBe('  ')
  })
  it('crops to a ratio, names ratios and lays out sprites', () => {
    expect(cropToRatio(200, 120, 1)).toEqual([40, 0, 120, 120])
    expect(cropToRatio(60, 200, 16 / 9, 50, 0)).toEqual([0, 0, 60, 34])
    expect(ratioLabel(1920, 1080)).toBe('16:9')
    const sheet = spriteLayout([{ name: 'a', width: 10, height: 5 }, { name: 'a', width: 4, height: 8 }, { name: 'b', width: 1, height: 1 }], 2, 2)
    expect([sheet.width, sheet.height]).toEqual([22, 18])
    expect(sheet.frames.map(f => [f.name, f.x, f.y])).toEqual([['a', 0, 0], ['a-2', 12, 0], ['b', 0, 10]])
  })
  it('emits real CSS patterns and escapes SVG labels', () => {
    expect(new Set((['stripes', 'dots', 'grid', 'checker'] as const).map(style => patternCss(style, 20, 2, '#000000', '#ffffff'))).size).toBe(4)
    expect(placeholderSvg(300, 200, '#ffffff', '#000000', '')).toContain('>300×200</text>')
    expect(placeholderSvg(300, 200, '#ffffff', '#000000', '<b> & "')).toContain('&lt;b&gt; &amp; &quot;')
  })
})
