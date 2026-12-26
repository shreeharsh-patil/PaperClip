import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { decompressFrames, parseGIF } from 'gifuct-js'

const MAX_FRAMES = 100
const MAX_TOTAL_PIXELS = 20_000_000
export type GifFrame = { rgba: Uint8ClampedArray; delay: number }
export type DecodedGif = { width: number; height: number; frames: GifFrame[] }

function validateDimensions(width: number, height: number, count: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 65535 || height > 65535) throw new Error('Invalid GIF dimensions.')
  if (count < 1 || count > MAX_FRAMES) throw new Error(`Choose between 1 and ${MAX_FRAMES} frames.`)
  if (width * height * count > MAX_TOTAL_PIXELS) throw new Error('The animation is too large. Use fewer or smaller frames.')
}

export function encodeGifFrames(width: number, height: number, frames: GifFrame[]): Uint8Array {
  validateDimensions(width, height, frames.length)
  const gif = GIFEncoder()
  for (const frame of frames) {
    if (frame.rgba.length !== width * height * 4) throw new Error('All GIF frames must have the same dimensions.')
    if (!Number.isFinite(frame.delay) || frame.delay < 20 || frame.delay > 60_000) throw new Error('Frame delay must be between 20 and 60000 milliseconds.')
    // Opaque frames keep more color precision; the alpha format costs a bit per channel.
    let opaque = true
    for (let i = 3; i < frame.rgba.length && opaque; i += 4) opaque = frame.rgba[i] === 255
    const format = opaque ? 'rgb565' : 'rgba4444'
    const palette = quantize(frame.rgba, 256, opaque ? { format } : { format, oneBitAlpha: true })
    const indices = applyPalette(frame.rgba, palette, format)
    const transparentIndex = palette.findIndex(color => color[3] === 0)
    gif.writeFrame(indices, width, height, { palette, delay: frame.delay, repeat: 0, dispose: 2, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) })
  }
  gif.finish()
  return gif.bytes()
}

export function decodeGifFrames(bytes: ArrayBuffer): DecodedGif {
  if (!/^GIF8[79]a$/.test(String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(6, bytes.byteLength))))) throw new Error('This file is not a GIF. Choose an animated or still GIF.')
  let parsed: ReturnType<typeof parseGIF>
  try { parsed = parseGIF(bytes) } catch { throw new Error('This GIF is damaged and could not be read.') }
  const { width, height } = parsed.lsd
  const count = parsed.frames.filter(frame => 'image' in frame).length
  validateDimensions(width, height, count)
  const patches = decompressFrames(parsed, true)
  if (patches.length !== count) throw new Error('Could not decode every GIF frame.')
  const pixels = new Uint8ClampedArray(width * height * 4)
  const output: GifFrame[] = []
  let previous: typeof patches[number] | undefined
  let restore: Uint8ClampedArray | undefined
  for (const frame of patches) {
    if (previous?.disposalType === 2) {
      // Browsers clear to transparent here, not to the logical background color.
      for (let y = previous.dims.top; y < previous.dims.top + previous.dims.height; y++) for (let x = previous.dims.left; x < previous.dims.left + previous.dims.width; x++) {
        if (x < 0 || x >= width || y < 0 || y >= height) continue
        const dest = (y * width + x) * 4
        pixels.fill(0, dest, dest + 4)
      }
    } else if (previous?.disposalType === 3 && restore) pixels.set(restore)
    restore = frame.disposalType === 3 ? pixels.slice() : undefined
    const { left, top, width: patchWidth, height: patchHeight } = frame.dims
    for (let y = 0; y < patchHeight; y++) for (let x = 0; x < patchWidth; x++) {
      const dx = left + x, dy = top + y
      if (dx < 0 || dx >= width || dy < 0 || dy >= height) continue
      const source = (y * patchWidth + x) * 4
      if (!frame.patch[source + 3]) continue
      const dest = (dy * width + dx) * 4
      pixels.set(frame.patch.subarray(source, source + 4), dest)
    }
    output.push({ rgba: pixels.slice(), delay: frame.delay })
    previous = frame
  }
  return { width, height, frames: output }
}
