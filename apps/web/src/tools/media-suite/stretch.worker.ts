/// <reference lib="webworker" />
import { changeTempo, shiftPitch } from './audio-suite-core'

self.onmessage = (event: MessageEvent<{ kind: 'tempo' | 'pitch'; channels: Float32Array[]; amount: number; rate: number }>) => {
  const { kind, channels, amount, rate } = event.data
  try {
    const output = (kind === 'tempo' ? changeTempo : shiftPitch)(channels, amount, rate)
    self.postMessage({ output }, { transfer: output.map(channel => channel.buffer as ArrayBuffer) })
  } catch (cause) { self.postMessage({ error: cause instanceof Error ? cause.message : 'Could not process this audio.' }) }
}
