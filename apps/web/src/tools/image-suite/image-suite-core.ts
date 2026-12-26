// Pure pixel operations and ICO/ASCII/palette helpers. Canvas composition lives in render.ts.

export type Rgb = [number, number, number]
const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export function hexToRgb(hex: string): Rgb {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#8196f5'
  return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as Rgb
}
export const rgbToHex = (rgb: ArrayLike<number>) => '#' + [0, 1, 2].map(i => clamp(Math.round(rgb[i]), 0, 255).toString(16).padStart(2, '0')).join('')

/** An ICO directory holding one PNG per size. */
export function wrapPngsAsIco(images: { bytes: Uint8Array; width: number; height: number }[]): Uint8Array {
  const headerSize = 6 + 16 * images.length
  const out = new Uint8Array(headerSize + images.reduce((sum, image) => sum + image.bytes.length, 0))
  const view = new DataView(out.buffer)
  view.setUint16(2, 1, true) // ICO type
  view.setUint16(4, images.length, true)
  let offset = headerSize
  images.forEach(({ bytes, width, height }, index) => {
    const entry = 6 + index * 16
    out[entry] = width >= 256 ? 0 : width
    out[entry + 1] = height >= 256 ? 0 : height
    view.setUint16(entry + 4, 1, true) // planes
    view.setUint16(entry + 6, 32, true) // bits per pixel
    view.setUint32(entry + 8, bytes.length, true)
    view.setUint32(entry + 12, offset, true)
    out.set(bytes, offset)
    offset += bytes.length
  })
  return out
}
export function wrapPngAsIco(pngBytes: Uint8Array, width: number, height: number): Uint8Array {
  return wrapPngsAsIco([{ bytes: pngBytes, width, height }])
}

// Machado, Oliveira & Fernandes (2009), severity 1.0. These apply to linear RGB.
const VISION: Record<string, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
}
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
const encode = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055)

export function simulateVision(data: Uint8ClampedArray, type: string) {
  const m = VISION[type]
  if (!m) throw new Error('Choose a type of color vision.')
  for (let i = 0; i < data.length; i += 4) {
    const r = LINEAR[data[i]], g = LINEAR[data[i + 1]], b = LINEAR[data[i + 2]]
    for (let c = 0; c < 3; c++) data[i + c] = encode(m[c * 3] * r + m[c * 3 + 1] * g + m[c * 3 + 2] * b)
  }
}

/**
 * Per-pixel color operations. `amount` uses the natural unit of each one: a 0-255 level for
 * threshold and solarize, a level count for posterize, gamma itself for gamma, otherwise a percentage.
 */
export function applyPixelFilter(data: Uint8ClampedArray, toolId: string, amount = 100, colorHex = '#8196f5', colorHex2 = '#ffffff', random: () => number = Math.random): void {
  const [rT, gT, bT] = hexToRgb(colorHex), [r2, g2, b2] = hexToRgb(colorHex2)
  const t = amount / 100
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2]
    if (toolId === 'invert-image') {
      r = 255 - r; g = 255 - g; b = 255 - b
    } else if (toolId === 'sepia-filter') {
      const nr = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189)
      const ng = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168)
      const nb = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131)
      r += (nr - r) * t; g += (ng - g) * t; b += (nb - b) * t
    } else if (toolId === 'threshold-image') {
      r = g = b = luma(r, g, b) >= amount ? 255 : 0
    } else if (toolId === 'posterize-image') {
      const step = 255 / (clamp(Math.round(amount), 2, 32) - 1)
      r = Math.round(r / step) * step; g = Math.round(g / step) * step; b = Math.round(b / step) * step
    } else if (toolId === 'solarize-image') {
      if (r > amount) r = 255 - r
      if (g > amount) g = 255 - g
      if (b > amount) b = 255 - b
    } else if (toolId === 'gamma-correction') {
      const power = 1 / clamp(amount, 0.05, 10)
      r = 255 * (r / 255) ** power; g = 255 * (g / 255) ** power; b = 255 * (b / 255) ** power
    } else if (toolId === 'colorize-image') {
      const l = luma(r, g, b) / 255
      r = rT * l; g = gT * l; b = bT * l
    } else if (toolId === 'duotone-generator') {
      const l = luma(r, g, b) / 255
      r = rT + (r2 - rT) * l; g = gT + (g2 - gT) * l; b = bT + (b2 - bT) * l
    } else if (toolId === 'film-grain') {
      const n = (random() - 0.5) * t * 160
      r += n; g += n; b += n
    }
    data[i] = r; data[i + 1] = g; data[i + 2] = b
  }
}

export type Adjustments = { brightness?: number; contrast?: number; saturation?: number; warmth?: number; hue?: number; fade?: number }
/** Photo adjustments in percent (-100..100, 0 is unchanged); hue is in degrees. */
export function adjust(data: Uint8ClampedArray, { brightness = 0, contrast = 0, saturation = 0, warmth = 0, hue = 0, fade = 0 }: Adjustments) {
  const gain = 1 + brightness / 100, slope = contrast >= 0 ? 1 + contrast / 50 : 1 + contrast / 100
  const s = 1 + saturation / 100, w = warmth * 0.4, lift = fade * 0.6
  const rad = hue * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad)
  // The feColorMatrix hue-rotate matrix, so results match CSS hue-rotate().
  const m = [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ]
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2]
    if (hue) {
      const nr = m[0] * r + m[1] * g + m[2] * b, ng = m[3] * r + m[4] * g + m[5] * b, nb = m[6] * r + m[7] * g + m[8] * b
      r = nr; g = ng; b = nb
    }
    r = (r * gain - 127.5) * slope + 127.5 + w; g = (g * gain - 127.5) * slope + 127.5; b = (b * gain - 127.5) * slope + 127.5 - w
    const l = luma(r, g, b)
    r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s
    if (lift) { r = lift + r * (1 - lift / 255); g = lift + g * (1 - lift / 255); b = lift + b * (1 - lift / 255) }
    data[i] = r; data[i + 1] = g; data[i + 2] = b
  }
}

/** Luminance with transparent pixels composited on white, so hidden color never creates edges. */
function lumaPlane(data: Uint8ClampedArray) {
  const plane = new Float32Array(data.length / 4)
  for (let p = 0, i = 0; p < plane.length; p++, i += 4) {
    const a = data[i + 3] / 255
    plane[p] = luma(data[i], data[i + 1], data[i + 2]) * a + 255 * (1 - a)
  }
  return plane
}
function boxBlur(source: Float32Array, w: number, h: number, radius: number) {
  const pass = (input: Float32Array, lines: number, length: number, lineStep: number, step: number) => {
    const out = new Float32Array(input.length), size = radius * 2 + 1
    for (let line = 0; line < lines; line++) {
      const at = (k: number) => input[line * lineStep + clamp(k, 0, length - 1) * step]
      let sum = 0
      for (let k = -radius; k <= radius; k++) sum += at(k)
      for (let k = 0; k < length; k++) { out[line * lineStep + k * step] = sum / size; sum += at(k + radius + 1) - at(k - radius) }
    }
    return out
  }
  return pass(pass(source, h, w, w, 1), w, h, 1, w)
}
/** Neighborhood effects drawn from luminance. `amount` is a 0-100 strength. */
export function applyKernel(data: Uint8ClampedArray, w: number, h: number, id: 'edge-detection' | 'emboss-image' | 'photo-to-sketch', amount: number) {
  const source = lumaPlane(data), strength = amount / 50
  const blurred = id === 'photo-to-sketch' ? boxBlur(boxBlur(source, w, h, Math.max(1, Math.round(1 + amount / 10))), w, h, Math.max(1, Math.round(1 + amount / 10))) : source
  for (let y = 0; y < h; y++) {
    const up = Math.max(0, y - 1) * w, mid = y * w, down = Math.min(h - 1, y + 1) * w
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 1), r = Math.min(w - 1, x + 1)
      let v: number
      if (id === 'photo-to-sketch') {
        // Color dodge of the photo with its inverted blur: flat areas go white, edges stay dark.
        const base = blurred[mid + x]
        v = base <= 0 ? 255 : Math.min(255, source[mid + x] / base * 255)
      } else if (id === 'emboss-image') {
        v = 128 + strength * (source[down + r] + source[down + x] + source[mid + r] - source[up + l] - source[up + x] - source[mid + l]) / 3
      } else {
        const gx = source[up + r] + 2 * source[mid + r] + source[down + r] - source[up + l] - 2 * source[mid + l] - source[down + l]
        const gy = source[down + l] + 2 * source[down + x] + source[down + r] - source[up + l] - 2 * source[up + x] - source[up + r]
        v = Math.hypot(gx, gy) * strength / 4
      }
      const i = (mid + x) * 4
      data[i] = data[i + 1] = data[i + 2] = v
    }
  }
}

/** Unsharp pass that ignores the color of transparent neighbors. */
export function sharpen(data: Uint8ClampedArray, w: number, h: number, amount: number) {
  const s = new Uint8ClampedArray(data), t = amount / 100
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    if (!s[i + 3]) continue
    const near = [(y * w + Math.max(0, x - 1)) * 4, (y * w + Math.min(w - 1, x + 1)) * 4, (Math.max(0, y - 1) * w + x) * 4, (Math.min(h - 1, y + 1) * w + x) * 4]
    const weight = s[near[0] + 3] + s[near[1] + 3] + s[near[2] + 3] + s[near[3] + 3]
    if (!weight) continue
    for (let c = 0; c < 3; c++) {
      const mean = (s[near[0] + c] * s[near[0] + 3] + s[near[1] + c] * s[near[1] + 3] + s[near[2] + c] * s[near[2] + 3] + s[near[3] + c] * s[near[3] + 3]) / weight
      data[i + c] = s[i + c] + t * (s[i + c] - mean)
    }
  }
}

/** Average color of each block, weighted by alpha. Returns the block grid as its own small image. */
export function blockAverages(data: Uint8ClampedArray, w: number, h: number, block: number) {
  const cols = Math.ceil(w / block), rows = Math.ceil(h / block), grid = new Uint8ClampedArray(cols * rows * 4)
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0
    for (let y = row * block; y < Math.min(h, (row + 1) * block); y++) for (let x = col * block; x < Math.min(w, (col + 1) * block); x++) {
      const i = (y * w + x) * 4, alpha = data[i + 3]
      r += data[i] * alpha; g += data[i + 1] * alpha; b += data[i + 2] * alpha; a += alpha; n++
    }
    const o = (row * cols + col) * 4
    if (a) { grid[o] = r / a; grid[o + 1] = g / a; grid[o + 2] = b / a; grid[o + 3] = a / n }
  }
  return { cols, rows, grid }
}
export function pixelate(data: Uint8ClampedArray, w: number, h: number, block: number) {
  const { cols, grid } = blockAverages(data, w, h, block)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (Math.floor(y / block) * cols + Math.floor(x / block)) * 4, i = (y * w + x) * 4
    data[i] = grid[o]; data[i + 1] = grid[o + 1]; data[i + 2] = grid[o + 2]; data[i + 3] = grid[o + 3]
  }
}

/** The most common color along the image border, which is what a plain backdrop looks like. */
export function backdropColor(data: Uint8ClampedArray, w: number, h: number): Rgb {
  const edge: number[] = []
  const add = (x: number, y: number) => { const i = (y * w + x) * 4; edge.push(data[i], data[i + 1], data[i + 2], data[i + 3]) }
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1) }
  for (let y = 1; y < h - 1; y++) { add(0, y); add(w - 1, y) }
  const [hex] = extractDominantColors(new Uint8ClampedArray(edge), 1)
  return hex ? hexToRgb(hex) : [255, 255, 255]
}

/**
 * Makes pixels near `key` transparent. Tolerance and softness are percentages of the RGB cube diagonal.
 * With `connected`, only areas that touch the image border are removed.
 */
export function removeColor(data: Uint8ClampedArray, w: number, h: number, key: Rgb, tolerance: number, softness = 0, connected = false) {
  const inner = tolerance / 100 * 441.673, outer = inner + softness / 100 * 441.673
  const distance = (p: number) => Math.hypot(data[p * 4] - key[0], data[p * 4 + 1] - key[1], data[p * 4 + 2] - key[2])
  const clear = (p: number) => {
    const d = distance(p)
    if (d <= inner) data[p * 4 + 3] = 0
    else if (d < outer) data[p * 4 + 3] = data[p * 4 + 3] * (d - inner) / (outer - inner)
  }
  if (!connected) { for (let p = 0; p < w * h; p++) clear(p); return }
  const seen = new Uint8Array(w * h), queue = new Int32Array(w * h)
  let head = 0, tail = 0
  const visit = (p: number) => { if (!seen[p] && (!data[p * 4 + 3] || distance(p) <= outer)) { seen[p] = 1; queue[tail++] = p } }
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1) }
  while (head < tail) {
    const p = queue[head++], x = p % w
    // Soft pixels are the rim of the subject; they fade but do not let the fill through.
    if (data[p * 4 + 3] && distance(p) > inner) continue
    if (x > 0) visit(p - 1)
    if (x < w - 1) visit(p + 1)
    if (p >= w) visit(p - w)
    if (p < w * (h - 1)) visit(p + w)
  }
  for (let k = 0; k < tail; k++) clear(queue[k])
}

/** Removes a green backdrop by how far green exceeds the other channels, then neutralizes the spill. */
export function removeGreen(data: Uint8ClampedArray, strength: number) {
  const cut = 130 - strength * 1.2, ramp = 40
  for (let i = 0; i < data.length; i += 4) {
    const other = Math.max(data[i], data[i + 2]), excess = data[i + 1] - other
    if (excess <= cut) continue
    data[i + 3] = data[i + 3] * Math.max(0, 1 - (excess - cut) / ramp)
    data[i + 1] = other
  }
}

/** Keeps dark ink on light paper: opacity follows darkness, color becomes the chosen ink. */
export function extractInk(data: Uint8ClampedArray, cutoff: number, ink: Rgb) {
  const ramp = Math.max(12, cutoff * 0.35)
  for (let i = 0; i < data.length; i += 4) {
    const l = luma(data[i], data[i + 1], data[i + 2])
    data[i + 3] = data[i + 3] * clamp((cutoff - l) / ramp, 0, 1)
    data[i] = ink[0]; data[i + 1] = ink[1]; data[i + 2] = ink[2]
  }
}

export function extractDominantColors(data: Uint8ClampedArray, maxColors = 6): string[] {
  const buckets = new Map<number, [number, number, number, number]>()
  // Inspect all pixels on small images and sample only when the image is large.
  const stride = Math.max(1, Math.ceil(data.length / 4 / 100_000)) * 4
  for (let i = 0; i < data.length; i += stride) {
    if (data[i + 3] < 128) continue
    const key = (Math.round(data[i] / 32) << 8) | (Math.round(data[i + 1] / 32) << 4) | Math.round(data[i + 2] / 32)
    const bucket = buckets.get(key) ?? [0, 0, 0, 0]
    bucket[0]++; bucket[1] += data[i]; bucket[2] += data[i + 1]; bucket[3] += data[i + 2]
    buckets.set(key, bucket)
  }
  // Report the mean of the real pixels, not the rounded bucket corner.
  return [...buckets.values()].sort((a, b) => b[0] - a[0]).slice(0, maxColors).map(([n, r, g, b]) => rgbToHex([r / n, g / n, b / n]))
}

export function imageDataToAscii(data: Uint8ClampedArray, width: number, height: number, invert = false): string {
  const ramp = '@%#*+=-:. '
  const lines: string[] = []
  for (let y = 0; y < height; y++) {
    let row = ''
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4, a = data[idx + 3] / 255
      const lum = luma(data[idx], data[idx + 1], data[idx + 2]) / 255
      // Transparent pixels stay blank in either direction.
      const shown = (invert ? 1 - lum : lum) * a + (1 - a)
      row += ramp[Math.min(ramp.length - 1, Math.floor(shown * ramp.length))]
    }
    lines.push(row)
  }
  return lines.join('\n')
}

/** Largest centered (or offset) rectangle of the given ratio. Position is 0-100 on each axis. */
export function cropToRatio(w: number, h: number, ratio: number, px = 50, py = 50): [number, number, number, number] {
  const cw = Math.max(1, Math.min(w, Math.round(h * ratio))), ch = Math.max(1, Math.min(h, Math.round(w / ratio)))
  return [Math.round((w - cw) * px / 100), Math.round((h - ch) * py / 100), cw, ch]
}
export function ratioLabel(w: number, h: number) {
  let a = w, b = h
  while (b) [a, b] = [b, a % b]
  return `${w / a}:${h / a}`
}

export type SpriteFrame = { name: string; width: number; height: number }
/** A uniform grid, with each frame at the top left of its cell. */
export function spriteLayout(frames: SpriteFrame[], columns: number, gap: number) {
  const cols = clamp(Math.round(columns) || 1, 1, frames.length), rows = Math.ceil(frames.length / cols)
  const cellW = Math.max(...frames.map(f => f.width)), cellH = Math.max(...frames.map(f => f.height))
  const used = new Set<string>()
  return {
    width: cols * cellW + (cols - 1) * gap, height: rows * cellH + (rows - 1) * gap,
    frames: frames.map((frame, i) => {
      let name = frame.name
      for (let n = 2; used.has(name); n++) name = `${frame.name}-${n}`
      used.add(name)
      return { name, x: (i % cols) * (cellW + gap), y: Math.floor(i / cols) * (cellH + gap), width: frame.width, height: frame.height }
    }),
  }
}

export type PatternStyle = 'stripes' | 'dots' | 'grid' | 'checker'
export function patternCss(style: PatternStyle, size: number, line: number, ink: string, paper: string) {
  const thick = Math.min(line, size)
  if (style === 'stripes') return `background: repeating-linear-gradient(45deg, ${ink} 0 ${thick}px, ${paper} ${thick}px ${size}px);`
  if (style === 'dots') return `background-color: ${paper};\nbackground-image: radial-gradient(circle, ${ink} ${thick}px, transparent ${thick + 0.5}px);\nbackground-size: ${size}px ${size}px;`
  if (style === 'grid') return `background-color: ${paper};\nbackground-image: linear-gradient(${ink} ${thick}px, transparent ${thick}px), linear-gradient(90deg, ${ink} ${thick}px, transparent ${thick}px);\nbackground-size: ${size}px ${size}px;`
  return `background: repeating-conic-gradient(${ink} 0% 25%, ${paper} 0% 50%) 0 0 / ${size * 2}px ${size * 2}px;`
}

export function placeholderSvg(width: number, height: number, background: string, color: string, text: string) {
  const escape = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const label = text.trim() || `${width}×${height}`
  const size = placeholderFontSize(width, height, label)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${size}" fill="${color}">${escape(label)}</text></svg>`
}
export const placeholderFontSize = (width: number, height: number, label: string) =>
  Math.max(8, Math.round(Math.min(height * 0.3, width * 0.85 / Math.max(1, Array.from(label).length) / 0.62)))
