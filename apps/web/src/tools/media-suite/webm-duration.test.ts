import { describe, expect, it } from 'vitest'
import { addWebmDuration, longestFreeze } from './webm-duration'

describe('WebM duration metadata', () => {
  it('adds a duration while keeping the unknown-size segment and original media bytes', async () => {
    const bytes = Uint8Array.from([
      0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
      0x1f, 0x43, 0xb6, 0x75, 0x80,
    ])
    const result = new Uint8Array(await (await addWebmDuration(new Blob([bytes], { type: 'video/webm' }), 1250)).arrayBuffer())
    expect(result[16]).toBe(0x92) // Info body is 7 original bytes plus an 11-byte duration element.
    expect([...result.slice(24, 27)]).toEqual([0x44, 0x89, 0x88])
    expect(new DataView(result.buffer).getFloat64(27)).toBe(1250)
    expect([...result.slice(-5)]).toEqual([0x1f, 0x43, 0xb6, 0x75, 0x80])
  })
  it('also adds a duration to audio-only recordings', async () => {
    const bytes = Uint8Array.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40])
    expect((await addWebmDuration(new Blob([bytes], { type: 'audio/webm;codecs=opus' }), 500)).size).toBe(bytes.length + 11)
  })
  it('leaves unknown or non-WebM input unchanged', async () => {
    const blob = new Blob(['other'], { type: 'video/mp4' })
    expect(await addWebmDuration(blob, 1000)).toBe(blob)
  })
})

describe('dropped frames', () => {
  const block = (track: number, ms: number) => [0xa3, 0x85, 0x80 | track, ms >> 8, ms & 255, 0x80, 0]
  const video = (blocks: number[][], start = 0) => Uint8Array.from([
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x16, 0x54, 0xae, 0x6b, 0x90, 0xae, 0x86, 0xd7, 0x81, 1, 0x83, 0x81, 2, 0xae, 0x86, 0xd7, 0x81, 2, 0x83, 0x81, 1,
    0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xe7, 0x82, start >> 8, start & 255, ...blocks.flat(),
  ])
  it('measures the longest gap between pictures and ignores sound', () => {
    expect(longestFreeze(video([block(2, 0), block(1, 500), block(2, 33), block(1, 900), block(2, 1533), block(2, 1566)]), 1600)).toBe(1500)
  })
  it('counts a picture that stops before the end', () => {
    expect(longestFreeze(video([block(2, 0), block(2, 33)]), 3033)).toBe(3000)
  })
  it('gives no answer for other files', () => {
    expect(longestFreeze(Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112]), 1000)).toBeUndefined()
  })
})
