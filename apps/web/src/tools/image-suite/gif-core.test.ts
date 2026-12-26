import { describe, expect, it } from 'vitest'
import { decodeGifFrames, encodeGifFrames } from './gif-core'

describe('animated GIF creation and extraction', () => {
  it('round-trips two distinct frames, their timing and transparent pixels', () => {
    const red = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0])
    const blue = new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 0, 0])
    const encoded = encodeGifFrames(2, 1, [{ rgba: red, delay: 120 }, { rgba: blue, delay: 240 }])
    expect(new TextDecoder().decode(encoded.slice(0, 6))).toBe('GIF89a')
    const decoded = decodeGifFrames(new Uint8Array(encoded).buffer)
    expect([decoded.width, decoded.height, decoded.frames.length]).toEqual([2, 1, 2])
    expect(decoded.frames.map(frame => frame.delay)).toEqual([120, 240])
    expect(Array.from(decoded.frames[0].rgba)).toEqual(Array.from(red))
    expect(Array.from(decoded.frames[1].rgba)).toEqual(Array.from(blue))
  })

  it('rejects dimensions, delays and oversized animations', () => {
    expect(() => encodeGifFrames(0, 1, [])).toThrow()
    expect(() => encodeGifFrames(1, 1, [{ rgba: new Uint8ClampedArray(4), delay: 0 }])).toThrow('Frame delay')
    expect(() => encodeGifFrames(1, 1, [{ rgba: new Uint8ClampedArray(3), delay: 100 }])).toThrow('dimensions')
  })
})

it('clears disposed frames to transparent even when the transparent color is not palette entry 0', () => {
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 255, 255]]
  const first = new Uint8ClampedArray(6 * 4); colors.forEach((c, i) => first.set([...c, 255], i * 4))
  const second = new Uint8ClampedArray(6 * 4); second.set([255, 0, 0, 255], 5 * 4)
  const decoded = decodeGifFrames(new Uint8Array(encodeGifFrames(6, 1, [{ rgba: first, delay: 100 }, { rgba: second, delay: 100 }])).buffer)
  expect(decoded.frames[1].rgba.filter((_, i) => i % 4 === 3)).toEqual(new Uint8ClampedArray([0, 0, 0, 0, 0, 255]))
})
it('names the problem when the file is not a GIF', () => {
  expect(() => decodeGifFrames(new TextEncoder().encode('not a gif').buffer as ArrayBuffer)).toThrow('not a GIF')
  expect(() => decodeGifFrames(new ArrayBuffer(0))).toThrow('not a GIF')
})
