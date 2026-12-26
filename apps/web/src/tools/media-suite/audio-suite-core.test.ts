import { describe, expect, it } from 'vitest'
import { changeSpeed, changeTempo, computeChannelsSpectrogram, computeSpectrogram, joinAudio, removeSilence, shiftPitch, swapChannels, synthBinaural, synthDtmf, synthSweep, waveformPeaks } from './audio-suite-core'

const tone = (frequency: number, seconds: number, rate: number, level = 0.5) => Float32Array.from({ length: seconds * rate }, (_, i) => level * Math.sin(2 * Math.PI * frequency * i / rate))
const pitch = (samples: Float32Array, rate: number, from = 0, to = samples.length) => {
  let first = -1, last = -1, count = -1
  for (let i = from + 1; i < to; i++) if (samples[i - 1] < 0 && samples[i] >= 0) { if (first < 0) first = i; last = i; count++ }
  return count * rate / (last - first)
}
const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
/** Goertzel power of one frequency. */
const power = (samples: Float32Array, frequency: number, rate: number) => {
  let re = 0, im = 0
  samples.forEach((value, i) => { re += value * Math.cos(2 * Math.PI * frequency * i / rate); im += value * Math.sin(2 * Math.PI * frequency * i / rate) })
  return Math.hypot(re, im) / samples.length * 2
}

describe('shared audio processing', () => {
  it('joins clips in order and expands mono into both stereo channels', () => {
    const result = joinAudio([[Float32Array.of(1, 2)], [Float32Array.of(3), Float32Array.of(4)]])
    expect(result.map(channel => [...channel])).toEqual([[1, 2, 3], [1, 2, 4]])
  })
  it('removes sustained quiet regions without deleting zero crossings or desynchronizing stereo', () => {
    const result = removeSilence([Float32Array.of(0.5, 0, 0.5, 0, 0, 0, 0.4), Float32Array.of(-0.5, 0, -0.5, 0, 0, 0, -0.4)], 10, -40, 0.3)
    expect([...result[0]]).toEqual([...Float32Array.of(0.5, 0, 0.5, 0.4)])
    expect([...result[1]]).toEqual([...Float32Array.of(-0.5, 0, -0.5, -0.4)])
  })
  it('does not discard audio when only one channel is quiet', () => {
    const result = removeSilence([Float32Array.of(0, 0, 0), Float32Array.of(0.5, 0.5, 0.5)], 10, -40, 0.2)
    expect(result[1]).toEqual(Float32Array.of(0.5, 0.5, 0.5))
  })
  it('mixes stereo to mono and duplicates mono to stereo', () => {
    expect(swapChannels([Float32Array.of(1, -1), Float32Array.of(-1, 1)])[0]).toEqual(Float32Array.of(0, 0))
    expect(swapChannels([Float32Array.of(0.25)]).map(channel => [...channel])).toEqual([[0.25], [0.25]])
  })
  it('changes speed by resampling to the requested duration', () => {
    expect(changeSpeed([Float32Array.of(0, 1, 0, -1)], 2)[0]).toEqual(Float32Array.of(0, 0))
    expect(changeSpeed([Float32Array.of(0, 1)], 0.5)[0]).toEqual(Float32Array.of(0, 0.5, 1, 1))
  })
  it('changes tempo while scaling length and preserves length on pitch shift', () => {
    const sine = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / 8000))
    const faster = changeTempo([sine], 1.5)
    expect(faster[0]!.length).toBe(Math.floor(4096 / 1.5))
    const shifted = shiftPitch([sine], 4)
    expect(shifted[0]!.length).toBe(4096)
  })
  it('keeps pitch and loudness steady at every tempo, and moves pitch by the exact interval', () => {
    const rate = 44_100, stereo = [tone(440, 1, rate), tone(880, 1, rate, 0.25)]
    for (const tempo of [0.5, 0.8, 1.3, 2]) {
      const result = changeTempo(stereo, tempo, rate)
      expect(result[0].length).toBe(Math.floor(rate / tempo))
      expect(Math.abs(pitch(result[0], rate) - 440)).toBeLessThan(3)
      expect(Math.abs(pitch(result[1], rate) - 880)).toBeLessThan(6)
      expect(Math.abs(rms(result[0]) / rms(stereo[0]) - 1)).toBeLessThan(0.03)
    }
    for (const semitones of [-12, -5, 7, 12]) {
      const [result] = shiftPitch([stereo[0]], semitones, rate)
      expect(Math.abs(pitch(result, rate) / (440 * 2 ** (semitones / 12)) - 1)).toBeLessThan(0.01)
    }
  })
  it('synthesizes separate ears, exact sweeps and standard keypad tone pairs', () => {
    const [left, right] = synthBinaural(200, 10, 1)
    expect(pitch(left, 44_100)).toBeCloseTo(200, 0)
    expect(pitch(right, 44_100)).toBeCloseTo(210, 0)
    const [sweep] = synthSweep(200, 1200, 2)
    expect(sweep.length).toBe(88_200)
    expect(Math.abs(pitch(sweep, 44_100, 0, 4410) - 225)).toBeLessThan(10)
    expect(Math.abs(pitch(sweep, 44_100, 83_790) - 1175)).toBeLessThan(10)
    const [dial] = synthDtmf('(5) #', 100, 50)
    expect(dial.length).toBe(4410 * 2 + 2205)
    expect(power(dial.subarray(0, 4410), 770, 44_100)).toBeGreaterThan(0.25)
    expect(power(dial.subarray(0, 4410), 1336, 44_100)).toBeGreaterThan(0.25)
    expect(power(dial.subarray(6615), 1477, 44_100)).toBeGreaterThan(0.25)
    expect([...dial.subarray(4410, 6615)].every(value => value === 0)).toBe(true)
    expect(() => synthDtmf('12x')).toThrow(/X/)
    expect(() => synthBinaural(NaN, 10, 1)).toThrow(/frequencies/)
    expect(() => synthSweep(200, 1200, 1e9)).toThrow(/duration/)
  })
  it('draws every channel and the full length of a clip', () => {
    const silent = new Float32Array(10), late = Float32Array.from(silent)
    late[9] = 0.5
    expect([...waveformPeaks([silent, late], 4)]).toEqual([0, 0, 0, 0.5])
    expect(waveformPeaks([Float32Array.of(0.25, 0.5)], 4)).toEqual(Float32Array.of(0.25, 0.25, 0.5, 0.5))
    const spec = computeChannelsSpectrogram([new Float32Array(2048), tone(1000, 0.256, 8000)], 256, 4)
    expect(Math.max(...spec.data)).toBeGreaterThan(0.5)
  })
  it('computes normalized FFT spectrogram bins', () => {
    const sine = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(2 * Math.PI * 1000 * i / 8000))
    const spec = computeSpectrogram(sine, 256, 20)
    expect(spec.bins).toBe(128)
    expect(spec.columns).toBe(20)
    expect(spec.data.length).toBe(128 * 20)
    expect(Math.max(...spec.data)).toBeGreaterThan(0.5)
  })
})
