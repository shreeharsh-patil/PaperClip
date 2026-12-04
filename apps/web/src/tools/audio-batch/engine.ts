export const ids = ['audio-trimmer', 'audio-volume', 'reverse-audio', 'audio-fade', 'normalize-audio', 'audio-inspector'] as const
export type Id = typeof ids[number]
export const maxBytes = 24 * 1024 * 1024
const maxSamples = 6_000_000
export const maxSeconds = 180

export type Wav = { sampleRate: number; channels: number; bits: number; encoding: 'PCM' | 'Float'; samples: Float32Array }
export type Options = { start: number; end?: number; gainDb: number; fadeIn: number; fadeOut: number; targetDb: number }
export const defaults: Options = { start: 0, gainDb: 0, fadeIn: 0.25, fadeOut: 0.25, targetDb: -1 }
const minRate = 8_000
const maxRate = 192_000

export function decodeWav(source: ArrayBuffer): Wav {
  const view = new DataView(source)
  const tag = (at: number, value: string) => [...value].every((char, i) => view.getUint8(at + i) === char.charCodeAt(0))
  if (view.byteLength < 12 || view.byteLength > maxBytes || !tag(0, 'RIFF') || !tag(8, 'WAVE')) {
    throw new Error('Choose a valid RIFF WAV file no larger than 24 MiB.')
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
    }
    if (tag(offset, 'data')) {
      if (data) throw new Error('WAV files with multiple data chunks are not supported.')
      data = { start, bytes }
    }
    offset = end + bytes % 2
  }
  if (!format || !data || data.bytes === 0) throw new Error('No playable samples were found in this WAV file.')
  const { codec, channels, sampleRate, rate, align, bits } = format
  if ((codec !== 1 || ![16, 24, 32].includes(bits)) && (codec !== 3 || bits !== 32)) {
    throw new Error('Use standard 16-, 24-, or 32-bit PCM WAV, or 32-bit float WAV. Compressed and extensible WAV are not supported.')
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
    throw new Error('Audio exceeds this workspace’s 3-minute or 6-million-sample processing limit.')
  }
  const samples = new Float32Array(count)
  for (let i = 0, at = data.start; i < count; i += 1, at += width) {
    if (codec === 3) {
      const value = view.getFloat32(at, true)
      if (!Number.isFinite(value)) throw new Error('The WAV contains an invalid float sample.')
      samples[i] = value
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
    const duration = length(wav), end = options.end ?? duration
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
