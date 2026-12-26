import { zipSync } from 'fflate'
import { stem } from '../media/engine'
import { wrap } from '../social-batch/engine'
import { gaussianBlur } from '../image-batch/engine'
import {
  adjust, applyKernel, applyPixelFilter, backdropColor, blockAverages, cropToRatio, extractDominantColors, extractInk, hexToRgb,
  imageDataToAscii, patternCss, pixelate, placeholderFontSize, placeholderSvg, ratioLabel, removeColor, removeGreen, sharpen,
  simulateVision, spriteLayout, wrapPngsAsIco, type PatternStyle,
} from './image-suite-core'
import { SPECS, type Options } from './specs'

export type OutFile = { name: string; blob: Blob; detail?: string }
export type Output = {
  files: OutFile[]; preview?: Blob; summary?: string; stats?: [string, string][]; palette?: string[]
  ascii?: string; text?: { label: string; value: string }; css?: string
}
const MAX_BYTES = 50 * 1024 * 1024, MAX_SIDE = 16384, MAX_PIXELS = 50_000_000
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' } as const
type Format = keyof typeof EXT
type Raster = HTMLCanvasElement | HTMLImageElement

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const w = Math.round(width), h = Math.round(height)
  if (!(w >= 1 && h >= 1)) throw new Error('The output would be empty. Enter a width and height of at least 1 pixel.')
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) throw new Error(`The output would be ${w} × ${h} pixels, which is too large. The limit is 50 megapixels and 16,384 pixels per side.`)
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas rendering is unavailable.')
  ctx.imageSmoothingQuality = 'high'
  return [canvas, ctx]
}
const toBlob = (canvas: HTMLCanvasElement, type = 'image/png', quality?: number) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => blob?.type === type ? resolve(blob) : reject(new Error(`This browser cannot save ${type.replace('image/', '').toUpperCase()} images. Choose another format.`)), type, quality))
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
const asBlob = (bytes: Uint8Array, type: string) => new Blob([new Uint8Array(bytes).buffer], { type })

async function encode(canvas: HTMLCanvasElement, format: Format, o: Options) {
  if (format !== 'jpeg') return toBlob(canvas, `image/${format}`, Number(o.quality) / 100)
  // JPEG has no transparency; without a matte the browser turns clear pixels black.
  const [flat, ctx] = canvasOf(canvas.width, canvas.height)
  ctx.fillStyle = String(o.matte); ctx.fillRect(0, 0, flat.width, flat.height); ctx.drawImage(canvas, 0, 0)
  return toBlob(flat, 'image/jpeg', Number(o.quality) / 100)
}

async function open(file: File): Promise<HTMLImageElement> {
  if (!file.size) throw new Error(`${file.name} is empty.`)
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is larger than 50 MiB.`)
  const svg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
  const url = URL.createObjectURL(svg ? new Blob([file], { type: 'image/svg+xml' }) : file)
  try {
    const image = new Image()
    image.src = url
    try { await image.decode() } catch { throw new Error(`Could not open ${file.name}. It is damaged or not an image format this browser supports.`) }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(`${file.name} has no usable width and height.`)
    if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) throw new Error(`${file.name} is larger than 50 megapixels.`)
    return image
  } finally { URL.revokeObjectURL(url) }
}
const wide = (r: Raster) => r instanceof HTMLImageElement ? r.naturalWidth : r.width
const tall = (r: Raster) => r instanceof HTMLImageElement ? r.naturalHeight : r.height

function copy(source: Raster, w = wide(source), h = tall(source)) {
  const [canvas, ctx] = canvasOf(w, h)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}
function pixels(source: Raster, change: (data: Uint8ClampedArray, w: number, h: number) => Uint8ClampedArray | void) {
  const canvas = source instanceof HTMLCanvasElement ? source : copy(source)
  const ctx = canvas.getContext('2d')!, image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const next = change(image.data, canvas.width, canvas.height)
  if (next) image.data.set(next)
  ctx.putImageData(image, 0, 0)
  return canvas
}
function rotate(source: Raster, degrees: number) {
  if (!degrees) return copy(source)
  const w = wide(source), h = tall(source), side = degrees % 180 !== 0
  const [canvas, ctx] = canvasOf(side ? h : w, side ? w : h)
  // Whole-pixel quarter turns, so nothing is resampled.
  if (degrees === 90) ctx.setTransform(0, 1, -1, 0, h, 0)
  else if (degrees === 180) ctx.setTransform(-1, 0, 0, -1, w, h)
  else ctx.setTransform(0, -1, 1, 0, 0, w)
  ctx.drawImage(source, 0, 0)
  return canvas
}
function flip(source: Raster, mode: string) {
  if (mode === 'none') return copy(source)
  const w = wide(source), h = tall(source), [canvas, ctx] = canvasOf(w, h)
  const x = mode !== 'v', y = mode !== 'h'
  ctx.setTransform(x ? -1 : 1, 0, 0, y ? -1 : 1, x ? w : 0, y ? h : 0)
  ctx.drawImage(source, 0, 0)
  return canvas
}
function crop(source: Raster, ratio: string, px = 50, py = 50) {
  if (ratio === 'none') return copy(source)
  const [a, b] = ratio.split(':').map(Number)
  const [x, y, w, h] = cropToRatio(wide(source), tall(source), a / b, px, py), [canvas, ctx] = canvasOf(w, h)
  ctx.drawImage(source, x, y, w, h, 0, 0, w, h)
  return canvas
}
function limit(source: Raster, maxW: number, maxH: number) {
  const w = wide(source), h = tall(source), scale = Math.min(1, maxW > 0 ? maxW / w : 1, maxH > 0 ? maxH / h : 1)
  return copy(source, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
}
/** Fits inside a square with clear padding. */
function square(source: Raster, side: number, background?: string) {
  const [canvas, ctx] = canvasOf(side, side), scale = side / Math.max(wide(source), tall(source))
  const w = Math.max(1, Math.round(wide(source) * scale)), h = Math.max(1, Math.round(tall(source) * scale))
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, side, side) }
  ctx.drawImage(source, Math.round((side - w) / 2), Math.round((side - h) / 2), w, h)
  return canvas
}
function vignette(source: Raster, amount: number, hex: string) {
  const canvas = copy(source), ctx = canvas.getContext('2d')!, w = canvas.width, h = canvas.height
  const [r, g, b] = hexToRgb(hex)
  ctx.globalCompositeOperation = 'source-atop' // leaves transparent areas transparent
  ctx.translate(w / 2, h / 2); ctx.scale(w / 2, h / 2)
  const shade = ctx.createRadialGradient(0, 0, 0.45, 0, 0, Math.SQRT2)
  shade.addColorStop(0, `rgba(${r},${g},${b},0)`); shade.addColorStop(1, `rgba(${r},${g},${b},${amount / 100})`)
  ctx.fillStyle = shade; ctx.fillRect(-1, -1, 2, 2)
  return canvas
}

const family = 'system-ui, sans-serif'
function windowFrame(id: string, image: Raster, o: Options) {
  const w = wide(image), h = tall(image), u = Math.max(0.6, Math.min(4, w / 900)), pad = Number(o.padding)
  const bar = Math.round((id === 'browser-mockup' ? 44 : 34) * u), radius = Math.round((id === 'windows-window-frame' ? 8 : 11) * u)
  const dark = o.chrome === 'dark', surface = dark ? '#2b2c31' : '#eceef2', ink = dark ? '#e7e8ec' : '#33363f', well = dark ? '#1c1d21' : '#ffffff'
  const [canvas, ctx] = canvasOf(w + pad * 2, h + bar + pad * 2)
  ctx.fillStyle = String(o.background); ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = Math.min(pad, 36 * u); ctx.shadowOffsetY = Math.min(pad / 3, 12 * u)
  ctx.fillStyle = surface; ctx.beginPath(); ctx.roundRect(pad, pad, w, h + bar, radius); ctx.fill(); ctx.restore()
  ctx.save(); ctx.beginPath(); ctx.roundRect(pad, pad, w, h + bar, radius); ctx.clip()
  ctx.fillStyle = surface; ctx.fillRect(pad, pad, w, bar)
  const middle = pad + bar / 2, title = String(o.title ?? '').trim()
  ctx.textBaseline = 'middle'; ctx.font = `${id === 'macos-window-frame' ? 600 : 400} ${Math.round(13 * u)}px ${family}`
  if (id === 'windows-window-frame') {
    ctx.fillStyle = ink; ctx.textAlign = 'left'
    if (title) ctx.fillText(title, pad + 14 * u, middle, Math.max(1, w - 160 * u))
    ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u); const s = 5 * u
    const minimize = pad + w - 115 * u, maximize = pad + w - 69 * u, close = pad + w - 23 * u
    ctx.beginPath(); ctx.moveTo(minimize - s, middle); ctx.lineTo(minimize + s, middle)
    ctx.rect(maximize - s, middle - s, s * 2, s * 2)
    ctx.moveTo(close - s, middle - s); ctx.lineTo(close + s, middle + s); ctx.moveTo(close + s, middle - s); ctx.lineTo(close - s, middle + s); ctx.stroke()
  } else {
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((dot, i) => { ctx.fillStyle = dot; ctx.beginPath(); ctx.arc(pad + (18 + i * 20) * u, middle, 6 * u, 0, Math.PI * 2); ctx.fill() })
    if (id === 'browser-mockup') {
      const left = pad + 84 * u, width = w - 84 * u - 18 * u
      if (width > 20 * u) {
        ctx.fillStyle = well; ctx.beginPath(); ctx.roundRect(left, middle - 13 * u, width, 26 * u, 13 * u); ctx.fill()
        ctx.fillStyle = ink; ctx.textAlign = 'left'; if (title) ctx.fillText(title, left + 14 * u, middle, Math.max(1, width - 28 * u))
      }
    } else if (title) { ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.fillText(title, pad + w / 2, middle, Math.max(1, w - 170 * u)) }
  }
  ctx.fillStyle = well; ctx.fillRect(pad, pad + bar, w, h)
  ctx.drawImage(image, pad, pad + bar); ctx.restore()
  return canvas
}
function deviceFrame(id: string, image: Raster, o: Options) {
  const phone = id === 'phone-mockup', ratio = phone ? 9 / 19.5 : 16 / 10, w = wide(image), h = tall(image)
  const [sx, sy, cw, ch] = o.fit === 'cover' ? cropToRatio(w, h, ratio) : [0, 0, w, h]
  let sw = o.fit === 'cover' ? cw : Math.max(w, Math.round(h * ratio)), sh = Math.round(sw / ratio)
  const zoom = Math.max(1, (phone ? 320 : 640) / sw); sw = Math.round(sw * zoom); sh = Math.round(sh * zoom)
  const pad = Number(o.padding), bezel = Math.round(sw * (phone ? 0.035 : 0.022)), lip = phone ? 0 : Math.round(sw * 0.075)
  const bodyW = sw + bezel * 2, bodyH = sh + bezel * 2, base = Math.round(sw * 0.045)
  const [canvas, ctx] = canvasOf(bodyW + lip * 2 + pad * 2, bodyH + (phone ? 0 : base) + pad * 2), x = pad + lip, y = pad
  ctx.fillStyle = String(o.background); ctx.fillRect(0, 0, canvas.width, canvas.height)
  const corner = Math.round(sw * (phone ? 0.13 : 0.022)), body = String(o.body)
  ctx.fillStyle = body; ctx.beginPath()
  ctx.roundRect(x, y, bodyW, bodyH, phone ? corner + bezel : [corner + bezel, corner + bezel, 0, 0]); ctx.fill()
  if (!phone) {
    ctx.beginPath(); ctx.roundRect(pad, y + bodyH, bodyW + lip * 2, base, [0, 0, base * 0.8, base * 0.8]); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(pad, y + bodyH, bodyW + lip * 2, Math.max(1, base * 0.12))
    ctx.beginPath(); ctx.roundRect(x + bodyW / 2 - sw * 0.07, y + bodyH, sw * 0.14, base * 0.35, [0, 0, base * 0.3, base * 0.3]); ctx.fill()
  }
  ctx.save(); ctx.beginPath(); ctx.roundRect(x + bezel, y + bezel, sw, sh, phone ? corner : Math.round(corner / 2)); ctx.clip()
  ctx.fillStyle = '#000000'; ctx.fillRect(x + bezel, y + bezel, sw, sh)
  const dw = Math.round(cw * zoom), dh = Math.round(ch * zoom)
  if (o.fit === 'cover') ctx.drawImage(image, sx, sy, cw, ch, x + bezel, y + bezel, sw, sh)
  else ctx.drawImage(image, x + bezel + Math.round((sw - dw) / 2), y + bezel + Math.round((sh - dh) / 2), dw, dh)
  ctx.restore()
  if (phone) { ctx.fillStyle = body; ctx.beginPath(); ctx.roundRect(x + bezel + sw * 0.36, y + bezel + sw * 0.03, sw * 0.28, sw * 0.075, sw * 0.04); ctx.fill() }
  return canvas
}
function addText(image: Raster, o: Options) {
  const canvas = copy(image), ctx = canvas.getContext('2d')!, w = canvas.width, h = canvas.height
  const value = String(o.title).trim()
  if (!value) throw new Error('Enter the text to add.')
  const type = Math.max(6, Math.round(h * Number(o.size) / 100)), pad = Math.round(Math.min(w, h) * 0.04), leading = type * 1.2
  ctx.font = `800 ${type}px ${family}`
  const max = Math.floor((h - pad * 2) / leading)
  if (max < 1) throw new Error('The text is too tall for this image. Reduce the text size.')
  let lines: string[]
  try { lines = wrap(value, w - pad * 2, s => ctx.measureText(s).width, max) } catch { throw new Error('The text does not fit. Shorten it or reduce the text size.') }
  const block = lines.length * leading, top = o.place === 'top' ? pad : o.place === 'middle' ? (h - block) / 2 : h - pad - block
  ctx.textAlign = o.align as CanvasTextAlign; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = type * 0.16
  ctx.strokeStyle = String(o.paper); ctx.fillStyle = String(o.ink)
  const x = o.align === 'left' ? pad : o.align === 'right' ? w - pad : w / 2
  lines.forEach((line, i) => { const y = top + (i + 0.5) * leading; if (o.outline) ctx.strokeText(line, x, y); ctx.fillText(line, x, y) })
  return canvas
}
function joinImages(images: Raster[], vertical: boolean, o: Options) {
  const cross = images.map(i => vertical ? wide(i) : tall(i)), target = Math.max(...cross), gap = Number(o.gap)
  const sizes = images.map((image, i) => { const k = o.match ? target / cross[i] : 1; return [Math.round(wide(image) * k), Math.round(tall(image) * k)] })
  const along = sizes.reduce((sum, s) => sum + s[vertical ? 1 : 0], 0) + gap * (images.length - 1)
  const [canvas, ctx] = canvasOf(vertical ? target : along, vertical ? along : target)
  if (o.fill) { ctx.fillStyle = String(o.background); ctx.fillRect(0, 0, canvas.width, canvas.height) }
  let at = 0
  images.forEach((image, i) => { const [w, h] = sizes[i]; ctx.drawImage(image, vertical ? 0 : at, vertical ? at : 0, w, h); at += (vertical ? h : w) + gap })
  return canvas
}
function halftone(image: Raster, o: Options) {
  const source = copy(image), step = Number(o.block), w = source.width, h = source.height
  const { cols, rows, grid } = blockAverages(source.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, step), [canvas, ctx] = canvasOf(w, h)
  ctx.fillStyle = String(o.paper); ctx.fillRect(0, 0, w, h); ctx.fillStyle = String(o.ink); ctx.beginPath()
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const i = (row * cols + col) * 4, light = (0.299 * grid[i] + 0.587 * grid[i + 1] + 0.114 * grid[i + 2]) / 255
    // Dot area follows darkness. At full black the dots reach the cell corners and close up.
    const radius = step * Math.SQRT1_2 * Math.sqrt((1 - light) * grid[i + 3] / 255)
    if (radius < 0.2) continue
    const x = (col + 0.5) * step, y = (row + 0.5) * step
    ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2)
  }
  ctx.fill()
  return canvas
}
function pixelArt(image: Raster, o: Options) {
  const w = wide(image), h = tall(image), source = copy(image), across = Math.min(Number(o.across), w), block = w / across, down = Math.max(1, Math.round(h / block))
  const data = source.getContext('2d')!.getImageData(0, 0, w, h).data
  const [small, sctx] = canvasOf(across, down), grid = sctx.createImageData(across, down)
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0
    const x0 = Math.floor(x * w / across), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / across)), y0 = Math.floor(y * h / down), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / down))
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) { const i = (v * w + u) * 4, k = data[i + 3]; r += data[i] * k; g += data[i + 1] * k; b += data[i + 2] * k; a += k; n++ }
    grid.data.set(a ? [r / a, g / a, b / a, a / n >= 128 ? 255 : 0] : [0, 0, 0, 0], (y * across + x) * 4)
  }
  applyPixelFilter(grid.data, 'posterize-image', Number(o.levels)); sctx.putImageData(grid, 0, 0)
  if (o.native) return small
  const scale = Math.max(1, Math.round(block)), [canvas, ctx] = canvasOf(across * scale, down * scale)
  ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, canvas.width, canvas.height)
  return canvas
}

function edit(id: string, image: Raster, o: Options): HTMLCanvasElement {
  const n = (key: string) => Number(o[key]), s = (key: string) => String(o[key]), w = wide(image), h = tall(image)
  switch (id) {
    case 'svg-to-png': return n('width') > 0 ? copy(image, n('width'), Math.max(1, n('width') * h / w)) : copy(image)
    case 'image-optimizer': case 'batch-compress': return limit(image, n('maxWidth'), 0)
    case 'batch-crop': return crop(image, s('ratio'), n('px'), n('py'))
    case 'image-rotate': case 'batch-rotate': return rotate(image, n('angle'))
    case 'image-flip': return flip(image, s('flip'))
    case 'image-transform': return crop(flip(rotate(image, n('angle')), s('flip')), s('ratio'), n('px'), n('py'))
    case 'batch-images': {
      const out = limit(flip(rotate(image, n('angle')), s('flip')), n('maxWidth'), n('maxHeight'))
      return o.gray ? pixels(out, data => adjust(data, { saturation: -100 })) : out
    }
    case 'circle-crop': {
      const cut = crop(image, '1:1', n('px'), n('py')), [canvas, ctx] = canvasOf(cut.width, cut.width), r = cut.width / 2
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(cut, 0, 0)
      return canvas
    }
    case 'rounded-corners': {
      const [canvas, ctx] = canvasOf(w, h)
      ctx.beginPath(); ctx.roundRect(0, 0, w, h, Math.min(w, h) / 2 * n('radius') / 100); ctx.clip(); ctx.drawImage(image, 0, 0)
      return canvas
    }
    case 'image-border': {
      const border = n('border'), edge = border + n('mat'), [canvas, ctx] = canvasOf(w + edge * 2, h + edge * 2)
      if (n('mat')) { ctx.fillStyle = s('paper'); ctx.fillRect(border, border, w + n('mat') * 2, h + n('mat') * 2) }
      ctx.clearRect(edge, edge, w, h)
      ctx.fillStyle = s('ink')
      ctx.fillRect(0, 0, canvas.width, border); ctx.fillRect(0, canvas.height - border, canvas.width, border)
      ctx.fillRect(0, border, border, canvas.height - border * 2); ctx.fillRect(canvas.width - border, border, border, canvas.height - border * 2)
      ctx.drawImage(image, edge, edge)
      return canvas
    }
    case 'browser-mockup': case 'macos-window-frame': case 'windows-window-frame': return windowFrame(id, image, o)
    case 'phone-mockup': case 'laptop-mockup': return deviceFrame(id, image, o)
    case 'screenshot-studio': {
      const pad = n('padding'), [canvas, ctx] = canvasOf(w + pad * 2, h + pad * 2), wash = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
      wash.addColorStop(0, s('ink')); wash.addColorStop(1, s('paper')); ctx.fillStyle = wash; ctx.fillRect(0, 0, canvas.width, canvas.height)
      const shape = () => { ctx.beginPath(); ctx.roundRect(pad, pad, w, h, Math.min(n('radius'), w / 2, h / 2)) }
      if (n('shadow')) {
        // The shadow is cast by an opaque card, then clipped to stay outside the screenshot.
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, canvas.width, canvas.height); ctx.roundRect(pad, pad, w, h, Math.min(n('radius'), w / 2, h / 2)); ctx.clip('evenodd')
        ctx.shadowColor = `rgba(0,0,0,${n('shadow') / 100})`; ctx.shadowBlur = pad * 0.6; ctx.shadowOffsetY = pad * 0.2; ctx.fillStyle = '#000'; shape(); ctx.fill(); ctx.restore()
      }
      ctx.save(); shape(); ctx.clip(); ctx.drawImage(image, pad, pad); ctx.restore()
      return canvas
    }
    case 'image-pixelate': return pixels(image, (data, pw, ph) => pixelate(data, pw, ph, n('block')))
    case 'pixel-art-maker': return pixelArt(image, o)
    case 'halftone-generator': return halftone(image, o)
    case 'hue-shift': return pixels(image, data => adjust(data, { hue: n('hue') }))
    case 'image-filters': {
      const k = n('amount') / 100, presets = {
        vivid: { saturation: 45, contrast: 15 }, noir: { saturation: -100, contrast: 30 }, vintage: { saturation: -25, warmth: 30, fade: 30, contrast: -5 },
        warm: { warmth: 40, saturation: 10 }, cool: { warmth: -40, saturation: 5 }, fade: { fade: 55, saturation: -20 },
      }
      const preset = presets[s('preset') as keyof typeof presets]
      return pixels(image, data => adjust(data, Object.fromEntries(Object.entries(preset).map(([key, value]) => [key, value * k]))))
    }
    case 'image-effects': {
      const amount = n('amount')
      if (o.effect === 'vignette') return vignette(image, amount, '#000000')
      return pixels(image, (data, pw, ph) => {
        if (o.effect === 'blur') return gaussianBlur(data, pw, ph, amount * 0.3)
        if (o.effect === 'sharpen') sharpen(data, pw, ph, amount * 2)
        else if (o.effect === 'pixelate') pixelate(data, pw, ph, Math.max(2, Math.round(Math.min(pw, ph) * amount / 600)))
        else if (o.effect === 'posterize') applyPixelFilter(data, 'posterize-image', Math.round(12 - amount / 10))
        else if (o.effect === 'grain') applyPixelFilter(data, 'film-grain', amount)
        else applyKernel(data, pw, ph, o.effect === 'emboss' ? 'emboss-image' : o.effect === 'edges' ? 'edge-detection' : 'photo-to-sketch', amount)
      })
    }
    case 'photo-editor': return pixels(crop(flip(rotate(image, n('angle')), s('flip')), s('ratio')), (data, pw, ph) => {
      adjust(data, { brightness: n('brightness'), contrast: n('contrast'), saturation: n('saturation'), warmth: n('warmth'), fade: n('fade') })
      if (n('sharpen')) sharpen(data, pw, ph, n('sharpen') * 1.5)
    })
    case 'add-text-to-image': return addText(image, o)
    case 'vignette-effect': return vignette(image, n('amount'), s('ink'))
    case 'image-color-blindness': return pixels(image, data => simulateVision(data, s('vision')))
    case 'edge-detection': case 'emboss-image': case 'photo-to-sketch': return pixels(image, (data, pw, ph) => applyKernel(data, pw, ph, id, n('amount')))
    case 'remove-background': return pixels(image, (data, pw, ph) => removeColor(data, pw, ph, o.auto ? backdropColor(data, pw, ph) : hexToRgb(s('key')), n('amount'), n('soft'), !!o.connected))
    case 'remove-white-background': return pixels(image, (data, pw, ph) => removeColor(data, pw, ph, [255, 255, 255], n('amount'), n('soft'), !!o.connected))
    case 'green-screen-remover': return pixels(image, data => removeGreen(data, n('amount')))
    case 'signature-extractor': return pixels(image, data => extractInk(data, n('amount'), hexToRgb(s('ink'))))
    case 'invert-image': case 'sepia-filter': case 'threshold-image': case 'posterize-image': case 'solarize-image': case 'gamma-correction':
    case 'colorize-image': case 'duotone-generator': case 'film-grain':
      return pixels(image, data => applyPixelFilter(data, id, n('amount'), String(o.ink), String(o.paper)))
    default: return copy(image) // plain format conversion
  }
}

function generate(id: string, o: Options): HTMLCanvasElement {
  const n = (key: string) => Number(o[key]), s = (key: string) => String(o[key])
  if (id === 'text-favicon') {
    const side = 512, [canvas, ctx] = canvasOf(side, side), label = Array.from(new Intl.Segmenter().segment(s('title').trim()), x => x.segment).slice(0, 3).join('')
    if (!label) throw new Error('Enter a letter or an emoji.')
    ctx.fillStyle = s('paper'); ctx.beginPath(); ctx.roundRect(0, 0, side, side, o.shape === 'circle' ? side / 2 : o.shape === 'rounded' ? side * 0.2 : 0); ctx.fill()
    let type = 360
    ctx.font = `800 ${type}px ${family}`
    let box = ctx.measureText(label)
    const room = side * (o.shape === 'circle' ? 0.68 : 0.8), grow = Math.min(1, room / Math.max(1, box.width), room / Math.max(1, box.actualBoundingBoxAscent + box.actualBoundingBoxDescent))
    type *= grow; ctx.font = `800 ${type}px ${family}`; box = ctx.measureText(label)
    // Center the inked box: the em box leaves letters visibly low.
    ctx.fillStyle = s('ink'); ctx.fillText(label, side / 2 - (box.actualBoundingBoxRight - box.actualBoundingBoxLeft) / 2, side / 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2)
    return canvas
  }
  if (!Number.isInteger(n('width')) || !Number.isInteger(n('height')) || n('width') < 16 || n('height') < 16 || n('width') > 4096 || n('height') > 4096) throw new Error('Enter a width and height between 16 and 4,096 pixels.')
  const w = n('width'), h = n('height'), [canvas, ctx] = canvasOf(w, h)
  if (id === 'placeholder-image') {
    const label = s('title').trim() || `${w}×${h}`
    ctx.fillStyle = s('paper'); ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = s('ink'); ctx.font = `700 ${placeholderFontSize(w, h, label)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(label, w / 2, h / 2, w * 0.94)
  } else if (id === 'background-generator') {
    if (o.style === 'solid') ctx.fillStyle = s('ink')
    else {
      // CSS linear-gradient geometry: 0° points up and angles run clockwise.
      const rad = n('degrees') * Math.PI / 180, dx = Math.sin(rad), dy = -Math.cos(rad), half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2
      const wash = o.style === 'radial' ? ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2) : ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half)
      wash.addColorStop(0, s('ink')); wash.addColorStop(1, s('paper')); ctx.fillStyle = wash
    }
    ctx.fillRect(0, 0, w, h)
  } else if (id === 'mesh-gradient-generator') {
    let state = n('seed') * 7919
    const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648 }
    ctx.fillStyle = s('c1'); ctx.fillRect(0, 0, w, h)
    const span = Math.max(w, h)
    for (let i = 0; i < 9; i++) {
      const [r, g, b] = hexToRgb(s(`c${(i + 1) % 4 + 1}`)), x = random() * w, y = random() * h, blob = ctx.createRadialGradient(x, y, 0, x, y, span * (0.35 + random() * 0.3))
      blob.addColorStop(0, `rgba(${r},${g},${b},.9)`); blob.addColorStop(1, `rgba(${r},${g},${b},0)`); ctx.fillStyle = blob; ctx.fillRect(0, 0, w, h)
    }
  } else if (id === 'noise-texture-generator') {
    const grain = Math.max(1, n('grain')), cols = Math.ceil(w / grain), rows = Math.ceil(h / grain), [tile, tctx] = canvasOf(cols, rows), noise = tctx.createImageData(cols, rows), k = n('amount') / 100
    for (let i = 0; i < noise.data.length; i += 4) {
      const a = Math.random(), level = (v: number) => 127.5 + (v - 0.5) * 255 * k
      noise.data[i] = level(a); noise.data[i + 1] = level(o.colored ? Math.random() : a); noise.data[i + 2] = level(o.colored ? Math.random() : a); noise.data[i + 3] = 255
    }
    tctx.putImageData(noise, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(tile, 0, 0, cols * grain, rows * grain)
  } else {
    const step = n('size'), line = Math.min(n('line'), step)
    ctx.fillStyle = s('paper'); ctx.fillRect(0, 0, w, h); ctx.fillStyle = s('ink')
    if (o.style === 'stripes') {
      ctx.strokeStyle = s('ink'); ctx.lineWidth = line; ctx.beginPath()
      const run = step * Math.SQRT2
      for (let x = -h - run; x < w + run; x += run) { ctx.moveTo(x - line, h + line); ctx.lineTo(x + h + line, -line) }
      ctx.stroke()
    } else if (o.style === 'dots') { ctx.beginPath(); for (let y = step / 2; y < h + step; y += step) for (let x = step / 2; x < w + step; x += step) { ctx.moveTo(x + line, y); ctx.arc(x, y, line, 0, Math.PI * 2) } ctx.fill() }
    else if (o.style === 'grid') { for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, line, h); for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, line) }
    else for (let y = 0, row = 0; y < h; y += step, row++) for (let x = row % 2 ? 0 : step; x < w; x += step * 2) ctx.fillRect(x, y, step, step)
  }
  return canvas
}

async function icoOf(source: Raster, sizes: number[]) {
  return asBlob(wrapPngsAsIco(await Promise.all(sizes.map(async side => ({ width: side, height: side, bytes: await bytesOf(await toBlob(square(source, side))) })))), 'image/x-icon')
}
async function faviconPack(source: Raster): Promise<OutFile[]> {
  const entries: Record<string, Uint8Array> = {}, ico = await icoOf(source, [16, 32, 48])
  entries['favicon.ico'] = await bytesOf(ico)
  for (const [name, side] of [['favicon-16x16.png', 16], ['favicon-32x32.png', 32], ['apple-touch-icon.png', 180], ['android-chrome-192x192.png', 192], ['android-chrome-512x512.png', 512]] as const) entries[name] = await bytesOf(await toBlob(square(source, side)))
  const encodeText = (value: string) => new TextEncoder().encode(value)
  entries['site.webmanifest'] = encodeText(JSON.stringify({ icons: [192, 512].map(side => ({ src: `/android-chrome-${side}x${side}.png`, sizes: `${side}x${side}`, type: 'image/png' })) }, null, 2))
  entries['favicon-tags.html'] = encodeText('<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">\n')
  return [{ name: 'favicon-pack.zip', blob: asBlob(zipSync(entries), 'application/zip'), detail: '8 files' }, { name: 'favicon.ico', blob: ico, detail: '16, 32 and 48 px' }]
}

const kib = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`
const imageStats = (file: File, image: Raster): [string, string][] => [['File', file.name], ['Dimensions', `${wide(image)} × ${tall(image)} px`], ['Aspect ratio', ratioLabel(wide(image), tall(image))], ['Megapixels', (wide(image) * tall(image) / 1e6).toFixed(2)], ['File size', kib(file.size)], ['Type', file.type || 'Unknown']]
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export async function zipFiles(files: OutFile[], name: string): Promise<OutFile> {
  const entries: Record<string, Uint8Array> = {}
  for (const file of files) entries[file.name] = await bytesOf(file.blob)
  return { name, blob: asBlob(zipSync(entries, { level: 0 }), 'application/zip'), detail: plural(files.length, 'file') }
}

export async function run(id: string, files: File[], raw: Options): Promise<Output> {
  const spec = SPECS[id]
  if (!spec) throw new Error('This image tool is not available.')
  // A typed number can be blank or out of range, so bound it here instead of trusting the input element.
  const o: Options = { ...raw }
  for (const c of spec.controls ?? []) if (c.type === 'number' || c.type === 'range') {
    const value = Number(o[c.key])
    if (!Number.isFinite(value) || value < c.min! || value > c.max!) throw new Error(`${c.label.replace(/ \(.*/, '')} must be between ${c.min} and ${c.max}.`)
  }
  const format = (spec.output === 'png' || spec.output === 'jpeg' || spec.output === 'webp' ? spec.output : o.format) as Format

  if (spec.generator) {
    if (id === 'css-pattern-generator') return { files: [], css: patternCss(o.style as PatternStyle, Number(o.size), Number(o.line), String(o.ink), String(o.paper)) }
    const canvas = generate(id, o)
    if (id === 'text-favicon') return { files: [...await faviconPack(canvas), { name: 'favicon-512.png', blob: await toBlob(canvas) }], preview: await toBlob(canvas), summary: 'Icon pack ready.' }
    const blob = await encode(canvas, format, o), out: OutFile[] = [{ name: `${id.replace(/-generator$/, '')}-${canvas.width}x${canvas.height}.${EXT[format]}`, blob }]
    if (id === 'placeholder-image') out.push({ name: `placeholder-image-${canvas.width}x${canvas.height}.svg`, blob: new Blob([placeholderSvg(canvas.width, canvas.height, String(o.paper), String(o.ink), String(o.title))], { type: 'image/svg+xml' }) })
    return { files: out, preview: blob, summary: `Generated ${canvas.width} × ${canvas.height} px.` }
  }

  const min = spec.min ?? 1, max = spec.max ?? 1
  if (files.length < min) throw new Error(min > 1 ? `Choose at least ${min} images.` : 'Choose an image file first.')
  if (files.length > max) throw new Error(max === 1 ? 'This tool works on one image at a time. Choose a single image.' : `Choose at most ${max} images.`)
  const name = stem(files[0].name)

  if (id === 'image-combine' || id.startsWith('screenshot-stitch')) {
    const canvas = joinImages(await Promise.all(files.map(open)), id === 'screenshot-stitch-vertical' || o.direction === 'v', o), blob = await encode(canvas, format, o)
    return { files: [{ name: `${id === 'image-combine' ? 'combined' : 'stitched'}.${EXT[format]}`, blob }], preview: blob, summary: `Joined ${files.length} images into ${canvas.width} × ${canvas.height} px.` }
  }
  if (id === 'sprite-sheet-generator') {
    const images = await Promise.all(files.map(open)), sheet = spriteLayout(images.map((image, i) => ({ name: stem(files[i].name), width: wide(image), height: tall(image) })), Number(o.columns), Number(o.gap))
    const [canvas, ctx] = canvasOf(sheet.width, sheet.height)
    images.forEach((image, i) => ctx.drawImage(image, sheet.frames[i].x, sheet.frames[i].y))
    const blob = await toBlob(canvas)
    const map = { image: 'sprite-sheet.png', width: canvas.width, height: canvas.height, frames: Object.fromEntries(sheet.frames.map(({ name: key, ...frame }) => [key, frame])) }
    return { files: [{ name: 'sprite-sheet.png', blob }, { name: 'sprite-sheet.json', blob: new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' }) }], preview: blob, summary: `Packed ${files.length} frames into ${canvas.width} × ${canvas.height} px.` }
  }
  if (id === 'image-dimensions' && files.length > 1) {
    const stats: [string, string][] = []
    for (const file of files) { const image = await open(file); stats.push([file.name, `${wide(image)} × ${tall(image)} px`]) }
    return { files: [], stats }
  }

  if (max === 1 || files.length === 1) {
    const file = files[0], image = await open(file)
    if (id === 'image-dimensions' || id === 'image-viewer') return { files: [], stats: imageStats(file, image), preview: file }
    if (id === 'image-to-base64') {
      const uri = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('Could not read this file.')); r.readAsDataURL(file) })
      const value = o.wrap === 'raw' ? uri.slice(uri.indexOf(',') + 1) : o.wrap === 'html' ? `<img src="${uri}" width="${wide(image)}" height="${tall(image)}" alt="">` : o.wrap === 'css' ? `background-image: url("${uri}");` : uri
      return { files: [{ name: `${name}-base64.txt`, blob: new Blob([value], { type: 'text/plain' }) }], text: { label: 'Base64 output', value }, summary: `Encoded ${kib(file.size)} as ${value.length.toLocaleString()} characters.` }
    }
    if (id === 'color-extractor' || id === 'image-palette') {
      const small = limit(image, 1200, 1200), palette = extractDominantColors(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data, Number(o.count))
      if (!palette.length) throw new Error('This image is fully transparent, so it has no colors to extract.')
      return { files: [], palette, css: id === 'image-palette' ? `:root {\n${palette.map((hex, i) => `  --color-${i + 1}: ${hex};`).join('\n')}\n}` : undefined, preview: file }
    }
    if (id === 'image-to-ascii') {
      // Monospace cells are about twice as tall as they are wide.
      const cols = Number(o.columns), rows = Math.max(1, Math.round(tall(image) / wide(image) * cols / 2)), small = copy(image, cols, rows)
      const ascii = imageDataToAscii(small.getContext('2d')!.getImageData(0, 0, cols, rows).data, cols, rows, !!o.invert)
      return { files: [{ name: `${name}-ascii.txt`, blob: new Blob([ascii], { type: 'text/plain' }) }], ascii }
    }
    if (id === 'image-to-ico') {
      const sizes = o.size === 'all' ? [16, 32, 48, 64, 128, 256] : [Number(o.size)], blob = await icoOf(image, sizes)
      return { files: [{ name: `${name}.ico`, blob, detail: `${sizes.join(', ')} px` }], preview: await toBlob(square(image, Math.max(...sizes))), summary: `Icon with ${plural(sizes.length, 'size')} ready.` }
    }
    if (id === 'favicon-generator') return { files: await faviconPack(image), preview: await toBlob(square(image, 180)), summary: 'Icon pack ready.' }
    if (id === 'app-icon-generator') {
      const entries: Record<string, Uint8Array> = {}, background = String(o.background)
      const sizes: [string, number][] = [...[20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180, 1024].map(side => [`ios/icon-${side}.png`, side] as [string, number]), ...Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }).map(([density, side]) => [`android/mipmap-${density}/ic_launcher.png`, side] as [string, number]), ['android/play-store-512.png', 512]]
      for (const [path, side] of sizes) entries[path] = await bytesOf(await toBlob(square(image, side, background)))
      return { files: [{ name: 'app-icons.zip', blob: asBlob(zipSync(entries), 'application/zip'), detail: plural(sizes.length, 'PNG file') }], preview: await toBlob(square(image, 180, background)), summary: 'Icon set ready.' }
    }
    if (id === 'image-split') {
      const w = wide(image), h = tall(image), cols = Number(o.columns), rows = Number(o.rows), tiles: OutFile[] = []
      if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw new Error('Rows and columns must be whole numbers.')
      if (cols > w || rows > h) throw new Error('The number of rows and columns cannot exceed the image dimensions.')
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = Math.floor(c * w / cols), y = Math.floor(r * h / rows), tw = Math.floor((c + 1) * w / cols) - x, th = Math.floor((r + 1) * h / rows) - y, [tile, ctx] = canvasOf(tw, th)
        ctx.drawImage(image, x, y, tw, th, 0, 0, tw, th)
        tiles.push({ name: `tile-r${r + 1}-c${c + 1}.png`, blob: await toBlob(tile) })
      }
      return { files: [await zipFiles(tiles, `${name}-${cols}x${rows}.zip`)], preview: file, summary: `Split into ${tiles.length} tiles, numbered by row and column.` }
    }
  }

  const out: OutFile[] = [], used = new Set<string>()
  let before = 0, after = 0
  const suffix = /-to-(png|jpg|webp)$/.test(id) ? '' : `-${id.replace(/^(batch|image)-|-(image|generator|filter|effect)$/g, '')}`
  for (const file of files) {
    const canvas = edit(id, await open(file), o), blob = await encode(canvas, format, o)
    let base = stem(file.name) + suffix
    for (let i = 2, first = base; used.has(base.toLowerCase()); i++) base = `${first}-${i}`
    used.add(base.toLowerCase())
    before += file.size; after += blob.size
    out.push({ name: `${base}.${EXT[format]}`, blob, detail: `${canvas.width} × ${canvas.height} px` })
    canvas.width = 0; canvas.height = 0
  }
  let summary = `Processed ${plural(files.length, 'image')}.`
  if (id === 'image-optimizer' || id === 'batch-compress') {
    summary = after < before ? `${kib(before)} reduced to ${kib(after)}, ${Math.round((1 - after / before) * 100)}% smaller.` : `The result (${kib(after)}) is not smaller than the original (${kib(before)}). Lower the quality or keep the original.`
  }
  return { files: out, preview: out[0].blob, summary }
}
