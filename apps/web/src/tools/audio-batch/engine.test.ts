import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeAudio, decodeWav, defaults, encodeWav, fromAudioBuffer, inspect, sniffSampleRate, transform, type Wav } from './engine'
import registry from './tools.json'

const make = (values: number[], channels = 1): Wav => ({
  sampleRate: 8000, channels, bits: 16, encoding: 'PCM', samples: Float32Array.from(values),
})
const read = (wav: Wav) => [...wav.samples]
const exportRead = (wav: Wav) => read(decodeWav(encodeWav(wav).bytes))
const time = (frames: number) => frames / 8000
afterEach(() => vi.unstubAllGlobals())

describe('local WAV operations', () => {
  it('keeps one canonical route per implemented operation', () => {
    expect(registry.map(t => t.id)).toEqual(['audio-trimmer', 'audio-volume', 'reverse-audio', 'audio-fade', 'normalize-audio', 'audio-inspector'])
    expect(registry.every(t => t.reference === '/tools/' + t.id + '/' && ['wav', 'mp3', 'm4a', 'ogg', 'mp4', 'webm'].every(format => t.formats.includes(format)))).toBe(true)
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
  it('reads extensible 24-bit WAV and unsigned 8-bit WAV without resampling', () => {
    const extensible = new DataView(new ArrayBuffer(68 + 3 + 1))
    new Uint8Array(extensible.buffer).set(new Uint8Array(encodeWav(make([0])).bytes).slice(0, 20))
    extensible.setUint32(4, 64, true); extensible.setUint32(16, 40, true); extensible.setUint16(20, 0xfffe, true)
    extensible.setUint16(22, 1, true); extensible.setUint32(24, 44_100, true); extensible.setUint32(28, 44_100 * 3, true)
    extensible.setUint16(32, 3, true); extensible.setUint16(34, 24, true); extensible.setUint16(44, 1, true)
    ;[...'data'].forEach((char, i) => extensible.setUint8(60 + i, char.charCodeAt(0)))
    extensible.setUint32(64, 3, true); extensible.setUint8(70, 0x40)
    expect(decodeWav(extensible.buffer)).toMatchObject({ sampleRate: 44_100, bits: 24, encoding: 'PCM', samples: Float32Array.of(0.5) })
    const eight = new DataView(encodeWav(make([0])).bytes)
    eight.setUint16(32, 1, true); eight.setUint16(34, 8, true); eight.setUint32(28, 8000, true)
    eight.setUint8(44, 192); eight.setUint8(45, 0)
    expect(read(decodeWav(eight.buffer as ArrayBuffer))).toEqual([0.5, -1])
  })
  it('finds the native sample rate in common file headers', () => {
    const ascii = (text: string) => [...text].map(char => char.charCodeAt(0))
    const buffer = (values: number[]) => Uint8Array.from(values).buffer
    expect(sniffSampleRate(encodeWav({ ...make([0]), sampleRate: 22_050 }).bytes)).toBe(22_050)
    expect(sniffSampleRate(buffer([0xff, 0xfb, 0x90, 0, 0, 0]))).toBe(44_100)
    expect(sniffSampleRate(buffer([...ascii('ID3'), 3, 0, 0, 0, 0, 0, 2, 0, 0, 0xff, 0xf3, 0x40, 0, 0]))).toBe(22_050)
    expect(sniffSampleRate(buffer([...ascii('fLaC'), ...Array(14).fill(0), 0x0a, 0xc4, 0x42]))).toBe(44_100)
    expect(sniffSampleRate(buffer([...ascii('OggS'), ...ascii('\u0001vorbis'), 0, 0, 0, 0, 1, 0x80, 0xbb, 0, 0]))).toBe(48_000)
    expect(sniffSampleRate(buffer([...ascii('OggS'), ...ascii('OpusHead')]))).toBe(48_000)
    expect(sniffSampleRate(buffer([0, 0, 0, 8, ...ascii('ftyp'), ...ascii('mp4a'), ...Array(24).fill(0), 0xac, 0x44, 0, 0]))).toBe(44_100)
    expect(sniffSampleRate(buffer([0x1a, 0x45, 0xdf, 0xa3, ...ascii('A_OPUS')]))).toBe(48_000)
    expect(sniffSampleRate(buffer([1, 2, 3]))).toBeUndefined()
  })
  it('accepts a typed end that only exceeds the clip by display rounding', () => {
    const source = make([0.25, 0.5, 0.25])
    expect(read(transform('audio-trimmer', source, { ...defaults, end: 0.0004 }))).toEqual([0.25, 0.5, 0.25])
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
  it('interleaves browser-decoded audio and preserves stereo when trimming', () => {
    const planes = [Float32Array.of(0.125, 0.25, 0.5), Float32Array.of(-0.125, -0.25, -0.5)]
    const decoded = fromAudioBuffer({ numberOfChannels: 2, length: 3, sampleRate: 8000, getChannelData: channel => planes[channel] })
    expect(decoded.encoding).toBe('Decoded')
    expect(read(decoded)).toEqual([0.125, -0.125, 0.25, -0.25, 0.5, -0.5])
    expect(read(transform('audio-trimmer', decoded, { ...defaults, start: time(1), end: time(2) }))).toEqual([0.25, -0.25])
  })
  it('rejects oversized, incomplete, or unsupported browser-decoded audio', () => {
    const valid = { numberOfChannels: 1, length: 1, sampleRate: 8000, getChannelData: () => Float32Array.of(0.5) }
    expect(() => fromAudioBuffer({ ...valid, numberOfChannels: 3 })).toThrow(/mono or stereo/i)
    expect(() => fromAudioBuffer({ ...valid, length: 4_800_001 })).toThrow(/10-minute/)
    expect(() => fromAudioBuffer({ ...valid, length: 2 })).toThrow(/incomplete/)
    expect(() => fromAudioBuffer({ ...valid, getChannelData: () => Float32Array.of(NaN) })).toThrow(/invalid sample/)
  })
  it('decodes non-WAV audio through the browser and closes its audio context', async () => {
    const close = vi.fn().mockResolvedValue(undefined)
    const decodeAudioData = vi.fn().mockResolvedValue({ numberOfChannels: 1, length: 2, sampleRate: 8000, getChannelData: () => Float32Array.of(0.25, -0.5) })
    vi.stubGlobal('AudioContext', class { close = close; decodeAudioData = decodeAudioData })
    const source = Uint8Array.of(0x49, 0x44, 0x33).buffer
    expect(read(await decodeAudio(source))).toEqual([0.25, -0.5])
    expect(decodeAudioData).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
  it('closes its audio context after a decode error', async () => {
    const close = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('AudioContext', class { close = close; decodeAudioData = vi.fn().mockRejectedValue(new Error('bad data')) })
    await expect(decodeAudio(Uint8Array.of(1, 2, 3).buffer)).rejects.toThrow(/could not decode/i)
    expect(close).toHaveBeenCalledOnce()
  })
})
