export const ids = ['audio-trimmer', 'audio-volume', 'reverse-audio', 'audio-fade', 'normalize-audio', 'audio-inspector'] as const
export type Id = typeof ids[number]
export const maxBytes = 100 * 1024 * 1024
const maxSamples = 40_000_000
export const maxSeconds = 600

export type Wav = { sampleRate: number; channels: number; bits: number; encoding: 'PCM' | 'Float' | 'Decoded'; samples: Float32Array }
export type Options = { start: number; end?: number; gainDb: number; fadeIn: number; fadeOut: number; targetDb: number }
export const defaults: Options = { start: 0, gainDb: 0, fadeIn: 0.25, fadeOut: 0.25, targetDb: -1 }
const minRate = 8_000
const maxRate = 192_000

/** Convert Web Audio's planar samples to the interleaved format used by the editor. */
export function fromAudioBuffer(audio: Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'>): Wav {
  const { numberOfChannels: channels, length: frames, sampleRate } = audio
  if (!Number.isInteger(channels) || channels < 1 || channels > 2 ||
      !Number.isInteger(sampleRate) || sampleRate < minRate || sampleRate > maxRate) {
    throw new Error('Use mono or stereo audio with a sample rate between 8 and 192 kHz.')
  }
  if (!Number.isInteger(frames) || frames < 1) throw new Error('No playable samples were found in this audio file.')
  if (frames * channels > maxSamples || frames / sampleRate > maxSeconds) {
    throw new Error('Audio exceeds this workspace’s 10-minute or 40-million-sample processing limit.')
  }
  const planes = Array.from({ length: channels }, (_, c) => audio.getChannelData(c))
  if (planes.some(plane => plane.length !== frames)) throw new Error('The decoded audio is incomplete.')
  const samples = new Float32Array(frames * channels)
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = planes[channel][frame]
      if (!Number.isFinite(sample)) throw new Error('The audio contains an invalid sample.')
      samples[frame * channels + channel] = sample
    }
  }
  return { sampleRate, channels, bits: 32, encoding: 'Decoded', samples }
}

/**
 * Read the native sample rate from a file header. decodeAudioData resamples to the
 * context's rate, so without this every file silently becomes the device rate (usually 48 kHz).
 */
export function sniffSampleRate(source: ArrayBuffer): number | undefined {
  const bytes = new Uint8Array(source), view = new DataView(source)
  const has = (at: number, value: string) => at >= 0 && at + value.length <= bytes.length &&
    [...value].every((char, i) => bytes[at + i] === char.charCodeAt(0))
  const search = (value: string, from: number, to: number) => {
    const first = value.charCodeAt(0), stop = Math.min(to, bytes.length)
    for (let at = bytes.indexOf(first, from); at >= 0 && at < stop; at = bytes.indexOf(first, at + 1)) if (has(at, value)) return at
    return -1
  }
  const valid = (rate: number | undefined) => rate && Number.isInteger(rate) && rate >= minRate && rate <= maxRate ? rate : undefined
  if (has(0, 'RIFF') && has(8, 'WAVE')) {
    const at = search('fmt ', 12, 65_536)
    return at >= 0 && at + 16 <= bytes.length ? valid(view.getUint32(at + 12, true)) : undefined
  }
  if (has(0, 'fLaC')) return bytes.length >= 21 ? valid(bytes[18] << 12 | bytes[19] << 4 | bytes[20] >> 4) : undefined
  if (has(0, 'OggS')) {
    if (search('OpusHead', 0, 4096) >= 0) return 48_000
    const at = search('\u0001vorbis', 0, 4096)
    return at >= 0 && at + 16 <= bytes.length ? valid(view.getUint32(at + 12, true)) : undefined
  }
  // Matroska/WebM: Opus always decodes at 48 kHz.
  if (view.byteLength >= 4 && view.getUint32(0) === 0x1a45dfa3) return search('A_OPUS', 0, 65_536) >= 0 ? 48_000 : undefined
  if (has(4, 'ftyp')) {
    for (let at = search('mp4a', 0, bytes.length); at >= 0; at = search('mp4a', at + 4, bytes.length)) {
      if (at + 32 > bytes.length) break
      // AudioSampleEntry stores the rate as 16.16 fixed point. Low rates can mean HE-AAC, which decodes at twice the core rate.
      const rate = valid(view.getUint32(at + 28) / 65_536)
      if (rate && view.getUint16(at + 8) === 0) return rate >= 32_000 ? rate : undefined
    }
    return undefined
  }
  let at = 0
  if (has(0, 'ID3') && bytes.length >= 10) at = 10 + ((bytes[6] & 127) << 21 | (bytes[7] & 127) << 14 | (bytes[8] & 127) << 7 | bytes[9] & 127)
  // Encoders may leave a little padding between the tag and the first MPEG frame.
  for (const stop = Math.min(bytes.length - 3, at + 4096); at < stop; at += 1) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) continue
    const version = bytes[at + 1] >> 3 & 3, layer = bytes[at + 1] >> 1 & 3, index = bytes[at + 2] >> 2 & 3
    const bitrate = bytes[at + 2] >> 4
    if (version === 1 || layer === 0 || index === 3 || bitrate === 0 || bitrate === 15) continue
    return [44_100, 48_000, 32_000][index] / (version === 3 ? 1 : version === 2 ? 2 : 4)
  }
  return undefined
}

/** Decode with the browser, keeping the file's own sample rate where it can be determined. */
export async function decodeWithBrowser(source: ArrayBuffer, sampleRate = sniffSampleRate(source)): Promise<AudioBuffer> {
  const AudioContextClass = globalThis.AudioContext
  if (!AudioContextClass) throw new Error('This browser cannot decode the selected audio format.')
  let context: AudioContext
  try { context = new AudioContextClass(sampleRate ? { sampleRate } : undefined) }
  catch { context = new AudioContextClass() }
  try {
    return await context.decodeAudioData(source.slice(0))
  } catch {
    throw new Error('The browser could not decode audio from this file. It may be damaged, have no audio track, or use an unsupported format. Try MP3, WAV, M4A or OGG.')
  } finally {
    await context.close().catch(() => undefined)
  }
}

/** Decode common audio formats locally. Preserve exact PCM WAV input when possible. */
export async function decodeAudio(source: ArrayBuffer): Promise<Wav> {
  if (!source.byteLength) throw new Error('This file is empty. Choose an audio file.')
  if (source.byteLength > maxBytes) throw new Error('Choose an audio file no larger than 100 MiB.')
  const bytes = new Uint8Array(source)
  const isWav = bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WAVE'
  if (isWav) {
    try { return decodeWav(source) } catch { /* Other WAV encodings can be decoded by the browser. */ }
  }
  return fromAudioBuffer(await decodeWithBrowser(source))
}

export function decodeWav(source: ArrayBuffer): Wav {
  const view = new DataView(source)
  const tag = (at: number, value: string) => [...value].every((char, i) => view.getUint8(at + i) === char.charCodeAt(0))
  if (view.byteLength < 12 || view.byteLength > maxBytes || !tag(0, 'RIFF') || !tag(8, 'WAVE')) {
    throw new Error('Choose a valid RIFF WAV file no larger than 100 MiB.')
  }
  const limit = view.getUint32(4, true) + 8
  if (limit < 12 || limit > view.byteLength) throw new Error('The WAV header points past the end of the file.')
  let format: { codec: number; channels: number; sampleRate: number; rate: number; align: number; bits: number } | undefined
  let data: { start: number; bytes: number } | undefined
  for (let offset = 12, count = 0; offset < limit; count += 1) {
    if (offset + 8 > limit || count >= 4096) throw new Error('The WAV chunk table is invalid.')
    const bytes = view.getUint32(offset + 4, true), start = offset + 8
    const end = start + bytes
    if (end + (bytes % 2) > limit) throw new Error('A WAV chunk is incomplete.')
    if (tag(offset, 'fmt ')) {
      if (bytes < 16 || format) throw new Error('The WAV format chunk is invalid.')
      format = { codec: view.getUint16(start, true), channels: view.getUint16(start + 2, true),
        sampleRate: view.getUint32(start + 4, true), rate: view.getUint32(start + 8, true),
        align: view.getUint16(start + 12, true), bits: view.getUint16(start + 14, true) }
      // WAVE_FORMAT_EXTENSIBLE keeps the real codec in the first two bytes of its sub-format GUID.
      if (format.codec === 0xfffe && bytes >= 40) format.codec = view.getUint16(start + 24, true)
    }
    if (tag(offset, 'data')) {
      if (data) throw new Error('WAV files with multiple data chunks are not supported.')
      data = { start, bytes }
    }
    offset = end + bytes % 2
  }
  if (!format || !data || data.bytes === 0) throw new Error('No playable samples were found in this WAV file.')
  const { codec, channels, sampleRate, rate, align, bits } = format
  if ((codec !== 1 || ![8, 16, 24, 32].includes(bits)) && (codec !== 3 || bits !== 32)) {
    throw new Error('Use standard 8-, 16-, 24-, or 32-bit PCM WAV, or 32-bit float WAV. Compressed WAV is not supported.')
  }
  if (channels < 1 || channels > 2 || sampleRate < minRate || sampleRate > maxRate) {
    throw new Error('Use mono or stereo audio with a sample rate between 8 and 192 kHz.')
  }
  const width = bits / 8
  if (align !== width * channels || rate !== align * sampleRate || data.bytes % align !== 0) {
    throw new Error('WAV sample boundaries do not match its format.')
  }
  const count = data.bytes / width
  if (count > maxSamples || count / channels / sampleRate > maxSeconds) {
    throw new Error('Audio exceeds this workspace’s 10-minute or 40-million-sample processing limit.')
  }
  const samples = new Float32Array(count)
  for (let i = 0, at = data.start; i < count; i += 1, at += width) {
    if (codec === 3) {
      const value = view.getFloat32(at, true)
      if (!Number.isFinite(value)) throw new Error('The WAV contains an invalid float sample.')
      samples[i] = value
    } else if (bits === 8) {
      samples[i] = (view.getUint8(at) - 128) / 128
    } else if (bits === 16) {
      samples[i] = view.getInt16(at, true) / 32768
    } else if (bits === 24) {
      const raw = view.getUint8(at) | view.getUint8(at + 1) << 8 | view.getUint8(at + 2) << 16
      samples[i] = (raw >= 0x800000 ? raw - 0x1000000 : raw) / 8388608
    } else {
      samples[i] = view.getInt32(at, true) / 2147483648
    }
  }
  return { sampleRate, channels, bits, encoding: codec === 3 ? 'Float' : 'PCM', samples }
}

export function length(wav: Wav) { return wav.samples.length / wav.channels / wav.sampleRate }

export function inspect(wav: Wav) {
  let peak = 0, energy = 0, over = 0
  for (const sample of wav.samples) {
    const abs = Math.abs(sample)
    if (abs > peak) peak = abs
    if (abs > 1) over += 1
    energy += sample * sample
  }
  return { duration: length(wav), frames: wav.samples.length / wav.channels, peak,
    rms: Math.sqrt(energy / wav.samples.length), over, sampleRate: wav.sampleRate,
    channels: wav.channels, encoding: wav.encoding, bits: wav.bits }
}

export function encodeWav(wav: Wav) {
  const size = wav.samples.length
  const { channels, sampleRate } = wav
  if (size === 0 || size > maxSamples || ![1, 2].includes(channels) || size % channels ||
      !Number.isInteger(sampleRate) || sampleRate < minRate || sampleRate > maxRate) throw new Error('Cannot export this audio format.')
  const bytes = new ArrayBuffer(44 + size * 2)
  const view = new DataView(bytes)
  const tag = (at: number, text: string) => [...text].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)))
  tag(0, 'RIFF'); view.setUint32(4, 36 + size * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true)
  tag(36, 'data'); view.setUint32(40, size * 2, true)
  let clipped = 0
  for (let i = 0; i < size; i += 1) {
    const sample = wav.samples[i]
    if (sample < -1 || sample > 1) clipped += 1
    const integer = Math.round(sample * 32768)
    view.setInt16(44 + 2 * i, Math.min(32767, Math.max(-32768, integer)), true)
  }
  return { bytes, clipped }
}

const bounded = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max

export function transform(id: Exclude<Id, 'audio-inspector'>, wav: Wav, options: Options): Wav {
  const { channels, sampleRate, samples } = wav
  const frames = samples.length / channels
  if (id === 'audio-trimmer') {
    const duration = length(wav)
    // The displayed duration is rounded to 0.1 ms, so accept an end that is only past the clip by rounding.
    const end = options.end !== undefined && options.end > duration && options.end <= duration + 0.0005 ? duration : options.end ?? duration
    if (!bounded(options.start, 0, duration) || !bounded(end, 0, duration) || end <= options.start) {
      throw new Error('Enter a valid range: 0 ≤ start < end ≤ duration.')
    }
    const first = Math.round(options.start * sampleRate), last = Math.round(end * sampleRate)
    if (last <= first) throw new Error('The trim range must contain at least one sample frame.')
    return { ...wav, samples: samples.subarray(first * channels, last * channels) }
  }
  const result = new Float32Array(samples.length)
  if (id === 'reverse-audio') {
    for (let frame = 0; frame < frames; frame += 1) {
      const from = (frames - frame - 1) * channels
      for (let c = 0; c < channels; c += 1) result[frame * channels + c] = samples[from + c]
    }
  } else if (id === 'audio-fade') {
    const duration = length(wav)
    if (!bounded(options.fadeIn, 0, duration) || !bounded(options.fadeOut, 0, duration)) {
      throw new Error('Fade lengths must be between zero and the clip duration.')
    }
    const enter = Math.round(options.fadeIn * sampleRate), exit = Math.round(options.fadeOut * sampleRate)
    if (enter + exit > frames) throw new Error('Fade-in and fade-out must fit without overlap.')
    for (let frame = 0; frame < frames; frame += 1) {
      const inGain = enter && frame < enter ? frame / Math.max(1, enter - 1) : 1
      const outGain = exit && frames - frame <= exit ? (frames - 1 - frame) / Math.max(1, exit - 1) : 1
      for (let c = 0; c < channels; c += 1) {
        const index = frame * channels + c
        result[index] = samples[index] * inGain * outGain
      }
    }
  } else {
    let gain = 1
    if (id === 'audio-volume') {
      if (!bounded(options.gainDb, -60, 24)) throw new Error('Gain must be between −60 and +24 dB.')
      gain = 10 ** (options.gainDb / 20)
    } else if (id === 'normalize-audio') {
      if (!bounded(options.targetDb, -24, 0)) throw new Error('Peak target must be between −24 and 0 dBFS.')
      const { peak } = inspect(wav)
      if (peak > 0) gain = 10 ** (options.targetDb / 20) / peak
    }
    for (let i = 0; i < samples.length; i += 1) result[i] = samples[i] * gain
  }
  return { ...wav, samples: result }
}
