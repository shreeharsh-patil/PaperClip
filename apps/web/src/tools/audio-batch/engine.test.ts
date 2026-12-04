import { describe, expect, it } from 'vitest'
import { decodeWav, defaults, encodeWav, inspect, transform, type Wav } from './engine'
import registry from './tools.json'

const make = (values: number[], channels = 1): Wav => ({
  sampleRate: 8000, channels, bits: 16, encoding: 'PCM', samples: Float32Array.from(values),
})
const read = (wav: Wav) => [...wav.samples]
const exportRead = (wav: Wav) => read(decodeWav(encodeWav(wav).bytes))
const time = (frames: number) => frames / 8000

describe('local WAV operations', () => {
  it('keeps one canonical route per implemented operation', () => {
    expect(registry.map(t => t.id)).toEqual(['audio-trimmer', 'audio-volume', 'reverse-audio', 'audio-fade', 'normalize-audio', 'audio-inspector'])
    expect(registry.every(t => t.reference === '/tools/' + t.id + '/' && t.formats.join() === 'wav')).toBe(true)
  })
  it('inspects PCM audio and produces a little-endian interleaved WAV that round trips', () => {
    const source = make([0, -1, 0.5, 0.5], 2)
    const { bytes, clipped } = encodeWav(source)
    expect(clipped).toBe(0)
    expect(new DataView(bytes).getUint32(40, true)).toBe(8)
    const parsed = decodeWav(bytes)
    expect(read(parsed)).toEqual(read(source))
    expect(inspect(parsed)).toMatchObject({ duration: time(2), frames: 2, peak: 1, rms: Math.sqrt(0.375), bits: 16, channels: 2, over: 0 })
  })
  it('accepts standard signed 24-bit and float32 WAV samples', () => {
    for (const [codec, bits, expected] of [[1, 24, -0.5], [3, 32, 1.125]]) {
      const original = new Uint8Array(encodeWav(make([0, 0])).bytes)
      const dataBytes = bits / 8
      const bytes = new ArrayBuffer(44 + dataBytes + dataBytes % 2)
      new Uint8Array(bytes).set(original.slice(0, 44))
      const v = new DataView(bytes)
      v.setUint32(4, bytes.byteLength - 8, true)
      v.setUint16(20, codec, true)
      v.setUint32(28, 8000 * dataBytes, true)
      v.setUint16(32, dataBytes, true)
      v.setUint16(34, bits, true)
      v.setUint32(40, dataBytes, true)
      if (codec === 3) v.setFloat32(44, expected, true)
      else v.setUint8(46, 0xc0)
      expect(read(decodeWav(bytes))).toEqual([expected])
    }
  })
  it('rejects overflowing chunk sizes and partially written files', () => {
    const { bytes } = encodeWav(make([0, 0]))
    expect(() => decodeWav(bytes.slice(0, -1))).toThrow(/end of the file/)
    new DataView(bytes).setUint32(40, 0xffffffff, true)
    expect(() => decodeWav(bytes)).toThrow(/chunk/)
  })
  it('rejects partial frames', () => {
    const { bytes } = encodeWav(make([0, 0], 2))
    new DataView(bytes).setUint32(40, 3, true)
    expect(() => decodeWav(bytes)).toThrow(/boundaries/)
  })
  it('trims to whole frames, and defaults to the actual ending', () => {
    const source = make([-0.25, 0.25, -0.5, 0.5, 0.25, -0.25], 2)
    const options = { ...defaults, start: time(1), end: time(2) }
    expect(exportRead(transform('audio-trimmer', source, options))).toEqual([-0.5, 0.5])
    expect(read(transform('audio-trimmer', source, { ...options, end: undefined }))).toEqual([-0.5, 0.5, 0.25, -0.25])
    expect(() => transform('audio-trimmer', source, { ...options, end: time(9) })).toThrow(/range/)
  })
  it('raises gain and reports each clipped sample on export', () => {
    const source = make([-0.75, 0.75, 0.125])
    const louder = transform('audio-volume', source, { ...defaults, gainDb: 20 * Math.log10(2) })
    const { bytes, clipped } = encodeWav(louder)
    expect(clipped).toBe(2)
    expect(read(decodeWav(bytes))).toEqual([-1, 32767 / 32768, 0.25])
    expect(() => transform('audio-volume', source, { ...defaults, gainDb: 30 })).toThrow(/gain/i)
  })
  it('reverses time without swapping stereo channels', () => {
    const source = make([0, -0.25, 0.5, -0.5, 0.75, -0.75], 2)
    expect(exportRead(transform('reverse-audio', source, defaults))).toEqual([0.75, -0.75, 0.5, -0.5, 0, -0.25])
    expect(read(source)).toEqual([0, -0.25, 0.5, -0.5, 0.75, -0.75])
  })
  it('produces linear fade ramps with zero endpoints and checks overlapping durations', () => {
    const source = make(Array(7).fill(0.5))
    expect(exportRead(transform('audio-fade', source, { ...defaults, fadeIn: time(3), fadeOut: time(3) }))).toEqual([0, 0.25, 0.5, 0.5, 0.5, 0.25, 0])
    expect(() => transform('audio-fade', source, { ...defaults, fadeIn: time(4), fadeOut: time(4) })).toThrow(/overlap/)
  })
  it('normalizes a shared peak across channels and leaves silence untouched', () => {
    const source = make([0.125, -0.25], 2)
    const normalized = transform('normalize-audio', source, { ...defaults, targetDb: 20 * Math.log10(0.5) })
    expect(exportRead(normalized)).toEqual([0.25, -0.5])
    expect(read(transform('normalize-audio', make([0]), defaults))).toEqual([0])
  })
})
