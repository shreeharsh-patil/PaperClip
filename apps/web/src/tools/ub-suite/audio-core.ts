export type NoiseKind = 'white' | 'pink' | 'brown'

/** Seamlessly loopable noise, peak-normalised to 0.9. */
export function noiseSamples(kind: NoiseKind, length: number, rate: number, random: () => number = Math.random): Float32Array {
  const fade = Math.min(Math.floor(rate / 10), Math.floor(length / 2))
  const raw = new Float32Array(length + fade)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0
  for (let i = 0; i < raw.length; i++) {
    const w = random() * 2 - 1
    if (kind === 'white') raw[i] = w
    else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; raw[i] = last } // 1/f² (−6 dB per octave)
    else { // Paul Kellet's 1/f filter (−3 dB per octave)
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      raw[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926
    }
  }
  const out = raw.slice(0, length)
  // Equal-power crossfade of the overshoot into the head, so the loop point does not click.
  for (let i = 0; i < fade; i++) { const t = i / fade * Math.PI / 2; out[i] = raw[i] * Math.sin(t) + raw[length + i] * Math.cos(t) }
  let peak = 0
  for (const x of out) peak = Math.max(peak, Math.abs(x))
  if (peak) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / peak
  return out
}

/** 16-bit mono PCM WAV. */
export function wavFile(samples: Float32Array, rate: number, gain = 1): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples.length * 2, true)
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x * gain)) * 32767), true))
  return view.buffer as ArrayBuffer
}
