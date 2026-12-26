// Chrome's MediaRecorder can omit duration from the WebM header, which prevents seeking.
// Add it to the existing Info element when the Segment uses the usual unknown size.
type Size = { length: number; value: number; unknown: boolean }
function readSize(bytes: Uint8Array, offset: number): Size | undefined {
  const first = bytes[offset]
  if (!first) return undefined
  let length = 1, marker = 0x80
  while (!(first & marker) && length < 8) { length++; marker >>= 1 }
  if (offset + length > bytes.length) return undefined
  let value = first & (marker - 1)
  let unknown = value === marker - 1
  for (let i = 1; i < length; i++) { value = value * 256 + bytes[offset + i]; unknown &&= bytes[offset + i] === 255 }
  return { length, value, unknown }
}
function writeSize(value: number, minLength: number): Uint8Array {
  let length = minLength
  while (length < 8 && value >= 2 ** (7 * length) - 1) length++
  const out = new Uint8Array(length)
  for (let i = length - 1; i >= 0; i--) { out[i] = value % 256; value = Math.floor(value / 256) }
  out[0] |= 1 << (8 - length)
  return out
}
function find(bytes: Uint8Array, sequence: number[], start = 0): number {
  outer: for (let i = start; i <= bytes.length - sequence.length; i++) {
    for (let j = 0; j < sequence.length; j++) if (bytes[i + j] !== sequence[j]) continue outer
    return i
  }
  return -1
}

export async function addWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !/^(?:audio|video)\/webm\b/.test(blob.type)) return blob
  const bytes = new Uint8Array(await blob.slice(0, 16_384).arrayBuffer())
  const segment = find(bytes, [0x18, 0x53, 0x80, 0x67])
  if (segment < 0) return blob
  const segmentSize = readSize(bytes, segment + 4)
  if (!segmentSize?.unknown) return blob
  const info = find(bytes, [0x15, 0x49, 0xa9, 0x66], segment + 4 + segmentSize.length)
  if (info < 0) return blob
  const size = readSize(bytes, info + 4)
  if (!size || size.unknown) return blob
  const body = info + 4 + size.length, end = body + size.value
  if (end > bytes.length) return blob
  let scale = 1_000_000
  for (let offset = body; offset < end;) {
    const first = bytes[offset]
    let idLength = 1, marker = 0x80
    while (!(first & marker) && idLength < 4) { idLength++; marker >>= 1 }
    const childSize = readSize(bytes, offset + idLength)
    if (!childSize || childSize.unknown) return blob
    const data = offset + idLength + childSize.length, next = data + childSize.value
    if (next > end || next <= offset) return blob
    if (idLength === 2 && first === 0x44 && bytes[offset + 1] === 0x89) return blob
    if (idLength === 3 && first === 0x2a && bytes[offset + 1] === 0xd7 && bytes[offset + 2] === 0xb1 && childSize.value <= 6) {
      scale = 0
      for (let i = data; i < next; i++) scale = scale * 256 + bytes[i]
    }
    offset = next
  }
  if (!scale) return blob
  const duration = new Uint8Array(11)
  duration.set([0x44, 0x89, 0x88])
  new DataView(duration.buffer).setFloat64(3, durationMs * 1_000_000 / scale)
  const updatedSize = writeSize(size.value + duration.length, size.length)
  return new Blob([blob.slice(0, info + 4), Uint8Array.from(updatedSize), blob.slice(body, end), duration, blob.slice(end)], { type: blob.type })
}

const containers = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]) // Segment, Cluster, Tracks, TrackEntry, BlockGroup

/**
 * The longest stretch, in ms, that one picture stays on screen in a MediaRecorder WebM.
 * An overloaded computer drops frames, which leaves such a gap. Undefined when the file can't be read this way.
 */
export function longestFreeze(bytes: Uint8Array, durationMs: number): number | undefined {
  let cluster = 0, entry = 0, videoTrack = -1, last = 0, frames = 0, longest = 0
  for (let offset = 0; offset < bytes.length;) {
    const first = bytes[offset]
    let idLength = 1, marker = 0x80
    while (!(first & marker) && idLength < 4) { idLength++; marker >>= 1 }
    let id = 0
    for (let i = 0; i < idLength; i++) id = id * 256 + bytes[offset + i]
    const size = readSize(bytes, offset + idLength)
    if (!size) break
    const data = offset + idLength + size.length
    if (containers.has(id)) { offset = data; continue }
    if (size.unknown) return undefined
    const number = () => { let value = 0; for (let i = data; i < data + size.value; i++) value = value * 256 + bytes[i]; return value }
    if (id === 0xe7) cluster = number()
    else if (id === 0xd7) entry = number()
    else if (id === 0x83 && number() === 1) videoTrack = entry
    else if (id === 0xa3 || id === 0xa1) {
      const track = readSize(bytes, data)
      if (track?.value === videoTrack && data + track.length + 2 <= bytes.length) {
        const at = cluster + ((bytes[data + track.length] << 8 | bytes[data + track.length + 1]) << 16 >> 16)
        longest = Math.max(longest, at - last)
        last = at
        frames++
      }
    }
    offset = data + size.value
  }
  return frames ? Math.max(longest, durationMs - last) : undefined
}

/** The same check for MP4: the longest time one picture is shown, from the sample tables or fragments. */
export function longestMp4Freeze(bytes: Uint8Array): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  type Track = { id: number; video: boolean; scale: number }
  let track: Track = { id: 0, video: false, scale: 0 }, fragment = 0, fragmentDefault = 0, longest = -1
  const tracks = new Map<number, Track>(), defaults = new Map<number, number>()
  const seen = (duration: number, scale: number) => { if (scale) longest = Math.max(longest, duration / scale * 1000) }
  const walk = (start: number, end: number) => {
    for (let at = start; at + 8 <= end;) {
      let size = view.getUint32(at), body = at + 8
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
      if (size === 1) { if (at + 16 > end) return; size = Number(view.getBigUint64(at + 8)); body += 8 }
      if (size === 0) size = end - at
      const next = at + size
      if (size < 8 || next > end) return
      const wide = bytes[body] === 1, flags = body + 4 <= end ? view.getUint32(body) & 0xffffff : 0
      if (type === 'trak') { track = { id: 0, video: false, scale: 0 }; walk(body, next); tracks.set(track.id, track) }
      else if (['moov', 'mdia', 'minf', 'stbl', 'mvex', 'moof', 'traf'].includes(type)) walk(body, next)
      else if (type === 'tkhd') track.id = view.getUint32(body + (wide ? 20 : 12))
      else if (type === 'mdhd') track.scale = view.getUint32(body + (wide ? 20 : 12))
      else if (type === 'hdlr') track.video = String.fromCharCode(...bytes.subarray(body + 8, body + 12)) === 'vide'
      else if (type === 'stts' && track.video) for (let i = 0, count = view.getUint32(body + 4); i < count && body + 16 + i * 8 <= next; i++) seen(view.getUint32(body + 12 + i * 8), track.scale)
      else if (type === 'trex') defaults.set(view.getUint32(body + 4), view.getUint32(body + 12))
      else if (type === 'tfhd') {
        fragment = view.getUint32(body + 4)
        const skip = body + 8 + (flags & 1 ? 8 : 0) + (flags & 2 ? 4 : 0)
        fragmentDefault = flags & 8 ? view.getUint32(skip) : defaults.get(fragment) ?? 0
      } else if (type === 'trun' && tracks.get(fragment)?.video) {
        const scale = tracks.get(fragment)!.scale, count = view.getUint32(body + 4)
        const stride = [0x100, 0x200, 0x400, 0x800].filter(bit => flags & bit).length * 4
        const first = body + 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
        if (!(flags & 0x100)) { if (count) seen(fragmentDefault, scale) }
        else for (let i = 0; i < count && first + i * stride + 4 <= next; i++) seen(view.getUint32(first + i * stride), scale)
      }
      at = next
    }
  }
  try { walk(0, bytes.length) } catch { return undefined }
  return longest < 0 ? undefined : longest
}
