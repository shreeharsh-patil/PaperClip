export const MAX_SAMPLES = 40_000_000

/** Keep channel alignment while removing only sustained silence. */
export function removeSilence(channels: Float32Array[], sampleRate: number, thresholdDb = -40, minSeconds = 0.2): Float32Array[] {
  if (!channels.length || channels.some(channel => channel.length !== channels[0].length)) throw new Error('Audio channels are invalid.')
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(thresholdDb) || thresholdDb < -80 || thresholdDb > 0 || !Number.isFinite(minSeconds) || minSeconds < 0.01 || minSeconds > 10) throw new Error('Choose a threshold from −80 to 0 dB and a minimum silence from 0.01 to 10 seconds.')
  const limit = 10 ** (thresholdDb / 20), minFrames = Math.max(1, Math.round(minSeconds * sampleRate))
  const ranges: [number, number][] = []
  let keepStart = 0, quietStart = -1
  for (let frame = 0; frame <= channels[0].length; frame++) {
    const quiet = frame < channels[0].length && channels.every(channel => Math.abs(channel[frame]) < limit)
    if (quiet && quietStart < 0) quietStart = frame
    if (!quiet && quietStart >= 0) {
      if (frame - quietStart >= minFrames) { if (quietStart > keepStart) ranges.push([keepStart, quietStart]); keepStart = frame }
      quietStart = -1
    }
  }
  if (keepStart < channels[0].length) ranges.push([keepStart, channels[0].length])
  const length = ranges.reduce((sum, [start, end]) => sum + end - start, 0)
  if (!length) throw new Error('No sound remains with this silence threshold.')
  return channels.map(channel => {
    const output = new Float32Array(length)
    let offset = 0
    for (const [start, end] of ranges) { output.set(channel.subarray(start, end), offset); offset += end - start }
    return output
  })
}

export function swapChannels(channels: Float32Array[]): Float32Array[] {
  if (channels.length === 1) return [channels[0].slice(), channels[0].slice()]
  if (channels.length !== 2 || channels[0].length !== channels[1].length) throw new Error('Choose mono or stereo audio.')
  const mono = new Float32Array(channels[0].length)
  for (let i = 0; i < mono.length; i++) mono[i] = (channels[0][i] + channels[1][i]) * 0.5
  return [mono]
}

export function joinAudio(clips: Float32Array[][]): Float32Array[] {
  if (clips.length < 2) throw new Error('Choose at least two audio files.')
  if (clips.some(clip => !clip.length || clip.length > 2 || clip.some(channel => channel.length !== clip[0].length))) throw new Error('Choose mono or stereo audio with matching channels.')
  const frames = clips.reduce((sum, clip) => sum + clip[0].length, 0)
  const count = Math.max(...clips.map(clip => clip.length))
  if (!frames || frames * count > MAX_SAMPLES) throw new Error('Combined audio exceeds the processing limit.')
  const result = Array.from({ length: count }, () => new Float32Array(frames))
  let offset = 0
  for (const clip of clips) {
    for (let channel = 0; channel < count; channel++) result[channel].set(clip[Math.min(channel, clip.length - 1)], offset)
    offset += clip[0].length
  }
  return result
}

/** Change playback speed, including pitch, while retaining a standard output sample rate. */
export function changeSpeed(channels: Float32Array[], factor: number): Float32Array[] {
  if (!channels.length || channels.some(channel => channel.length !== channels[0].length) || !Number.isFinite(factor) || factor < 0.5 || factor > 2) throw new Error('Choose valid audio and a speed between 0.5× and 2×.')
  const frames = Math.max(1, Math.floor(channels[0].length / factor))
  if (frames * channels.length > MAX_SAMPLES) throw new Error('Output audio exceeds the processing limit.')
  return channels.map(channel => {
    const output = new Float32Array(frames)
    for (let i = 0; i < frames; i++) {
      const source = i * factor, left = Math.floor(source), mix = source - left
      output[i] = channel[left] * (1 - mix) + channel[Math.min(left + 1, channel.length - 1)] * mix
    }
    return output
  })
}

/**
 * Time-stretch audio while keeping pitch, using WSOLA: every segment is taken from the spot near its ideal
 * position that best matches how the previous segment would have continued, then crossfaded in.
 * All channels share the same offsets so the stereo image stays intact.
 */
export function changeTempo(channels: Float32Array[], tempo: number, sampleRate = 44_100): Float32Array[] {
  if (!channels.length || !channels[0].length || channels.some(c => c.length !== channels[0].length) || !Number.isFinite(tempo) || tempo < 0.5 || tempo > 2) {
    throw new Error('Choose valid audio and a tempo between 0.5× and 2×.')
  }
  if (Math.abs(tempo - 1) < 1e-4) return channels.map(c => c.slice())
  const inLen = channels[0].length
  const outLen = Math.max(1, Math.floor(inLen / tempo))
  if (outLen * channels.length > MAX_SAMPLES) throw new Error('Output audio exceeds the processing limit.')
  const hop = Math.min(inLen, Math.max(16, Math.round(sampleRate * 0.024)))
  const reach = Math.round(sampleRate * 0.0125)
  const lastStart = inLen - hop
  let guide = channels[0]
  if (channels.length > 1) {
    guide = new Float32Array(inLen)
    for (const channel of channels) for (let i = 0; i < inLen; i++) guide[i] += channel[i]
  }
  const score = (from: number, natural: number, step: number) => {
    let dot = 0, energy = 1e-9
    const count = Math.min(hop, inLen - natural)
    for (let i = 0; i < count; i += step) {
      const value = guide[from + i]
      dot += value * guide[natural + i]
      energy += value * value
    }
    return dot / Math.sqrt(energy)
  }
  const coarse = Math.max(1, Math.round(sampleRate / 11_025))
  const fade = Float32Array.from({ length: hop }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / hop))
  const output = channels.map(channel => {
    const out = new Float32Array(outLen)
    out.set(channel.subarray(0, Math.min(hop, outLen)))
    return out
  })
  let position = 0
  for (let outPos = hop; outPos < outLen; outPos += hop) {
    const ideal = Math.min(lastStart, Math.round(outPos * tempo)), natural = position + hop
    const low = Math.max(0, ideal - reach), high = Math.min(lastStart, ideal + reach)
    let best = ideal, bestScore = natural < inLen ? score(ideal, natural, coarse) + 1e-9 : Infinity
    for (let from = low; from <= high && bestScore < Infinity; from += coarse) {
      const value = score(from, natural, coarse)
      if (value > bestScore) { best = from; bestScore = value }
    }
    if (coarse > 1 && bestScore < Infinity) {
      const middle = best
      bestScore = -Infinity
      for (let from = Math.max(low, middle - coarse); from <= Math.min(high, middle + coarse); from++) {
        const value = score(from, natural, 1)
        if (value > bestScore || (value === bestScore && from === middle)) { best = from; bestScore = value }
      }
    }
    channels.forEach((channel, index) => {
      const out = output[index]
      for (let i = 0; i < hop && outPos + i < outLen; i++) {
        const previous = natural + i < inLen ? channel[natural + i] : channel[best + i]
        out[outPos + i] = previous * (1 - fade[i]) + channel[best + i] * fade[i]
      }
    })
    position = best
  }
  return output
}

/** Shift pitch by semitones (-12..+12) while preserving original duration. */
export function shiftPitch(channels: Float32Array[], semitones: number, sampleRate = 44_100): Float32Array[] {
  if (!channels.length || !Number.isFinite(semitones) || semitones < -12 || semitones > 12) {
    throw new Error('Choose a pitch shift between -12 and +12 semitones.')
  }
  if (Math.abs(semitones) < 1e-4) return channels.map(c => c.slice())
  const pitchFactor = 2 ** (semitones / 12)
  const stretched = changeTempo(channels, 1 / pitchFactor, sampleRate)
  const targetLen = channels[0].length
  return stretched.map(channel => {
    const out = new Float32Array(targetLen)
    for (let i = 0; i < targetLen; i++) {
      const src = i * pitchFactor
      const left = Math.min(channel.length - 1, Math.floor(src))
      const right = Math.min(channel.length - 1, left + 1)
      const mix = src - Math.floor(src)
      out[i] = channel[left]! * (1 - mix) + channel[right]! * mix
    }
    return out
  })
}

/** Compute normalized dB magnitude frames via Hann-windowed radix-2 FFT. */
export function computeSpectrogram(channel: Float32Array, fftSize = 512, columns = 180): { bins: number; columns: number; data: Float32Array } {
  const n = Math.max(64, Math.min(2048, 1 << Math.floor(Math.log2(fftSize))))
  const bins = n >> 1
  const cols = Math.max(1, Math.min(columns, Math.max(1, channel.length)))
  const data = new Float32Array(cols * bins)
  const hann = new Float32Array(n)
  for (let i = 0; i < n; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)))

  const re = new Float32Array(n)
  const im = new Float32Array(n)
  const maxStart = Math.max(0, channel.length - n)

  for (let col = 0; col < cols; col++) {
    const start = cols === 1 ? 0 : Math.floor((col * maxStart) / (cols - 1))
    re.fill(0); im.fill(0)
    for (let i = 0; i < n && start + i < channel.length; i++) {
      re[i] = channel[start + i]! * hann[i]!
    }
    // Bit-reversal permutation
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        const tr = re[i]!; re[i] = re[j]!; re[j] = tr
        const ti = im[i]!; im[i] = im[j]!; im[j] = ti
      }
    }
    // Cooley-Tukey butterflies
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len
      const wlenRe = Math.cos(ang), wlenIm = Math.sin(ang)
      for (let i = 0; i < n; i += len) {
        let wRe = 1, wIm = 0
        for (let j = 0; j < len / 2; j++) {
          const uRe = re[i + j]!, uIm = im[i + j]!
          const vRe = re[i + j + len / 2]! * wRe - im[i + j + len / 2]! * wIm
          const vIm = re[i + j + len / 2]! * wIm + im[i + j + len / 2]! * wRe
          re[i + j] = uRe + vRe; im[i + j] = uIm + vIm
          re[i + j + len / 2] = uRe - vRe; im[i + j + len / 2] = uIm - vIm
          const nextRe = wRe * wlenRe - wIm * wlenIm
          wIm = wRe * wlenIm + wIm * wlenRe
          wRe = nextRe
        }
      }
    }
    for (let b = 0; b < bins; b++) {
      const mag = Math.hypot(re[b]!, im[b]!) / (n * 0.5)
      const db = 20 * Math.log10(Math.max(mag, 1e-5))
      data[col * bins + b] = Math.max(0, Math.min(1, (db + 80) / 80))
    }
  }
  return { bins, columns: cols, data }
}

/** Loudest absolute sample in each column across every channel, covering the whole clip. */
export function waveformPeaks(channels: Float32Array[], columns: number): Float32Array {
  const length = channels[0]?.length ?? 0
  const peaks = new Float32Array(columns)
  if (!length) return peaks
  for (let column = 0; column < columns; column++) {
    const from = Math.floor(column * length / columns)
    const to = Math.max(from + 1, Math.floor((column + 1) * length / columns))
    for (const channel of channels) for (let i = from; i < to; i++) peaks[column] = Math.max(peaks[column], Math.abs(channel[i]))
  }
  return peaks
}

/** Combine per-channel spectrograms so sound in any channel, or out of phase between them, stays visible. */
export function computeChannelsSpectrogram(channels: Float32Array[], fftSize = 512, columns = 180) {
  const [first, ...rest] = channels.map(channel => computeSpectrogram(channel, fftSize, columns))
  for (const other of rest) for (let i = 0; i < first.data.length; i++) first.data[i] = Math.max(first.data[i], other.data[i])
  return first
}

export const DTMF_FREQS: Record<string, [number, number]> = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], 'A': [697, 1633],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], 'B': [770, 1633],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], 'C': [852, 1633],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477], 'D': [941, 1633],
}

/** Five-millisecond ramps prevent clicks where a tone starts and stops. */
function ramp(index: number, length: number, sampleRate: number) {
  const edge = Math.min(length / 2, sampleRate * 0.005)
  return Math.min(1, index / edge, (length - 1 - index) / edge)
}

function checkTone(seconds: number, sampleRate: number, ...frequencies: number[]) {
  if (!Number.isFinite(seconds) || seconds < 0.1 || seconds > 300) throw new Error('Choose a duration between 0.1 and 300 seconds.')
  if (frequencies.some(value => !Number.isFinite(value) || value < 20 || value > Math.min(20_000, sampleRate / 2))) throw new Error('Choose frequencies between 20 and 20,000 Hz.')
}

/** One pure tone per ear. The beat only exists when the two ears hear different frequencies, so never mix them. */
export function synthBinaural(base: number, beat: number, seconds: number, sampleRate = 44_100): [Float32Array, Float32Array] {
  if (!Number.isFinite(beat) || beat < 0.1 || beat > 40) throw new Error('Choose a beat offset between 0.1 and 40 Hz.')
  checkTone(seconds, sampleRate, base, base + beat)
  const length = Math.round(seconds * sampleRate)
  const tone = (frequency: number) => Float32Array.from({ length }, (_, i) => 0.3 * ramp(i, length, sampleRate) * Math.sin(2 * Math.PI * frequency * i / sampleRate))
  return [tone(base), tone(base + beat)]
}

/** Linear sweep from one frequency to another. */
export function synthSweep(start: number, end: number, seconds: number, sampleRate = 44_100): [Float32Array] {
  checkTone(seconds, sampleRate, start, end)
  const length = Math.round(seconds * sampleRate)
  return [Float32Array.from({ length }, (_, i) => {
    const t = i / sampleRate
    return 0.3 * ramp(i, length, sampleRate) * Math.sin(2 * Math.PI * (start * t + (end - start) * t * t / (2 * seconds)))
  })]
}

/** Dial a sequence of keypad digits. Spaces, brackets, dots and dashes in phone numbers are ignored. */
export function synthDtmf(sequence: string, toneMs = 200, gapMs = 80, sampleRate = 44_100): [Float32Array] {
  const keys = [...sequence.toUpperCase().replace(/[\s().-]/g, '')]
  if (!keys.length) throw new Error('Enter at least one key to dial.')
  const unknown = keys.find(key => !Object.hasOwn(DTMF_FREQS, key))
  if (unknown) throw new Error(`“${unknown}” is not a keypad tone. Use 0–9, *, # and A–D.`)
  if (keys.length > 100) throw new Error('Enter at most 100 keys.')
  if (![toneMs, gapMs].every(Number.isFinite) || toneMs < 40 || toneMs > 2000 || gapMs < 40 || gapMs > 2000) throw new Error('Tone and gap lengths must be between 40 and 2000 milliseconds.')
  const tone = Math.round(toneMs * sampleRate / 1000), gap = Math.round(gapMs * sampleRate / 1000)
  const output = new Float32Array(keys.length * (tone + gap) - gap)
  keys.forEach((key, index) => {
    const [low, high] = DTMF_FREQS[key], offset = index * (tone + gap)
    for (let i = 0; i < tone; i++) output[offset + i] = 0.3 * ramp(i, tone, sampleRate) * (Math.sin(2 * Math.PI * low * i / sampleRate) + Math.sin(2 * Math.PI * high * i / sampleRate))
  })
  return [output]
}
