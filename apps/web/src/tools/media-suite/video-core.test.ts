import { describe, expect, it } from 'vitest'
import { suggestedBitrate, videoPlan, type VideoOptions } from './video-core'

const options: VideoOptions = { start: 2, end: 6, speed: 2, width: 640, height: 360, aspect: '1:1', rotation: 90, flip: 'horizontal', bitrate: 2_000_000, format: 'webm' }

describe('video export planning', () => {
  it('uses the chosen trim interval and leaves other operations at full duration', () => {
    expect(videoPlan('video-trim', 1920, 1080, 10, options)).toMatchObject({ start: 2, end: 6, speed: 1, width: 1920, height: 1080, mute: false })
    expect(videoPlan('video-speed', 1920, 1080, 10, options)).toMatchObject({ start: 0, end: 10, speed: 2 })
  })
  it('centers a square crop and rotates dimensions when requested', () => {
    expect(videoPlan('video-crop', 1920, 1080, 10, options)).toMatchObject({ sourceX: 420, sourceY: 0, sourceWidth: 1080, sourceHeight: 1080, width: 1080, height: 1080 })
    expect(videoPlan('video-rotate', 1920, 1080, 10, options)).toMatchObject({ width: 1080, height: 1920, rotation: 90, flipX: true })
  })
  it('uses explicit resize dimensions, limits compressed width, and mutes only when asked', () => {
    expect(videoPlan('video-resize', 1920, 1080, 10, options)).toMatchObject({ width: 640, height: 360 })
    expect(videoPlan('video-compress', 1920, 1080, 10, options)).toMatchObject({ width: 1280, height: 720 })
    expect(videoPlan('mute-video', 1920, 1080, 10, options).mute).toBe(true)
  })
  it('suggests a bitrate below the source for compression and not below it for other edits', () => {
    const tenSecondsAt = (mbps: number) => mbps * 1_000_000 / 8 * 10
    expect(suggestedBitrate('video-compress', tenSecondsAt(1), 10)).toBe(0.5)
    expect(suggestedBitrate('video-compress', tenSecondsAt(16), 10)).toBe(2)
    expect(suggestedBitrate('video-trim', tenSecondsAt(10), 10)).toBe(12)
    expect(suggestedBitrate('video-trim', tenSecondsAt(0.1), 10)).toBe(1)
    expect(suggestedBitrate('video-trim', 1, Infinity)).toBe(1)
  })
  it('rejects invalid ranges and sizes before the browser starts recording', () => {
    expect(() => videoPlan('video-trim', 1920, 1080, 10, { ...options, start: 6, end: 2 })).toThrow(/start and end/)
    expect(() => videoPlan('video-speed', 1920, 1080, 10, { ...options, speed: 0 })).toThrow(/Speed/)
    expect(() => videoPlan('video-resize', 1920, 1080, 10, { ...options, width: 0 })).toThrow(/dimensions/)
  })
})
