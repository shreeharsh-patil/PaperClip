// Read-only EXIF reader for JPEG, PNG, WebP, TIFF and HEIC/AVIF. Every offset is bounds-checked.

const IMAGE: Record<number, string> = {
  0x010e: 'Description', 0x010f: 'Camera make', 0x0110: 'Camera model', 0x0112: 'Orientation', 0x011a: 'X resolution', 0x011b: 'Y resolution',
  0x0128: 'Resolution unit', 0x0131: 'Software', 0x0132: 'Modified', 0x013b: 'Artist', 0x8298: 'Copyright',
  0x9c9b: 'Title', 0x9c9c: 'Comment', 0x9c9d: 'Author', 0x9c9e: 'Keywords', 0x9c9f: 'Subject',
}
const PHOTO: Record<number, string> = {
  0x829a: 'Exposure time', 0x829d: 'Aperture', 0x8822: 'Exposure program', 0x8827: 'ISO', 0x9003: 'Taken', 0x9004: 'Digitized', 0x9010: 'Time zone',
  0x9011: 'Time zone (taken)', 0x9204: 'Exposure bias', 0x9207: 'Metering mode', 0x9209: 'Flash', 0x920a: 'Focal length', 0x9286: 'User comment',
  0xa002: 'Pixel width', 0xa003: 'Pixel height', 0xa402: 'Exposure mode', 0xa403: 'White balance', 0xa405: 'Focal length (35 mm)', 0xa420: 'Image ID',
  0xa430: 'Camera owner', 0xa431: 'Camera serial number', 0xa432: 'Lens specification', 0xa433: 'Lens make', 0xa434: 'Lens model', 0xa435: 'Lens serial number',
}
const GPS: Record<number, string> = { 0x07: 'GPS time (UTC)', 0x0d: 'GPS speed', 0x11: 'GPS image direction', 0x12: 'GPS datum', 0x1d: 'GPS date (UTC)' }
const ORIENTATIONS = ['', 'Normal', 'Mirrored', 'Rotated 180°', 'Mirrored, rotated 180°', 'Mirrored, rotated 90° left', 'Rotate 90° right to view', 'Mirrored, rotated 90° right', 'Rotate 90° left to view']
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
export type ExifRow = { label: string; value: string }

function findTiff(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
  const afterHeader = (at: number) => text(at, 6) === 'Exif\0\0' ? at + 6 : at
  if (/^(?:II\*\0|MM\0\*)/.test(text(0, 4))) return 0
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2
    while (at + 4 <= bytes.length && bytes[at] === 0xff) {
      const marker = bytes[at + 1]
      if (marker === 0xff) { at++; continue }
      if (marker === 0xda || marker === 0xd9) break
      if (marker === 0xe1 && text(at + 4, 6) === 'Exif\0\0') return at + 10
      at += 2 + view.getUint16(at + 2)
    }
    return -1
  }
  if (text(1, 3) === 'PNG') {
    for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) if (text(at + 4, 4) === 'eXIf') return afterHeader(at + 8)
    return -1
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    for (let at = 12; at + 8 <= bytes.length;) {
      const size = view.getUint32(at + 4, true)
      if (text(at, 4) === 'EXIF') return afterHeader(at + 8)
      at += 8 + size + (size & 1)
    }
    return -1
  }
  if (text(4, 4) === 'ftyp') {
    // HEIF stores EXIF as an item; its header is distinctive enough to find directly.
    for (let at = 8; at + 14 < bytes.length; at++) {
      if (bytes[at] === 0x45 && text(at, 6) === 'Exif\0\0' && /^(?:II\*\0|MM\0\*)/.test(text(at + 6, 4))) return at + 6
    }
    return -1
  }
  throw new Error('Choose a JPEG, PNG, WebP, HEIC, AVIF or TIFF image.')
}

/** Returns the metadata rows; an empty list means the file holds no EXIF. */
export function readExif(bytes: Uint8Array): ExifRow[] {
  const base = findTiff(bytes)
  if (base < 0) return []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const little = bytes[base] === 0x49
  if (!/^(?:II\*\0|MM\0\*)$/.test(String.fromCharCode(...bytes.subarray(base, base + 4)))) return []
  type Entry = { type: number; count: number; at: number }
  const readIfd = (offset: number) => {
    const entries = new Map<number, Entry>()
    const start = base + offset
    if (!offset || start + 2 > bytes.length) return entries
    const count = view.getUint16(start, little)
    for (let i = 0; i < count && start + 14 + i * 12 <= bytes.length; i++) {
      const at = start + 2 + i * 12
      const type = view.getUint16(at + 2, little), length = view.getUint32(at + 4, little), size = (SIZES[type] ?? 0) * length
      if (!size) continue
      const valueAt = size <= 4 ? at + 8 : base + view.getUint32(at + 8, little)
      if (valueAt + size <= bytes.length) entries.set(view.getUint16(at, little), { type, count: length, at: valueAt })
    }
    return entries
  }
  const numbers = ({ type, count, at }: Entry): number[] => Array.from({ length: Math.min(count, 64) }, (_, i) => {
    const p = at + i * SIZES[type]
    switch (type) {
      case 3: return view.getUint16(p, little)
      case 4: case 13: return view.getUint32(p, little)
      case 5: return view.getUint32(p, little) / view.getUint32(p + 4, little)
      case 6: return view.getInt8(p)
      case 8: return view.getInt16(p, little)
      case 9: return view.getInt32(p, little)
      case 10: return view.getInt32(p, little) / view.getInt32(p + 4, little)
      case 11: return view.getFloat32(p, little)
      case 12: return view.getFloat64(p, little)
      default: return bytes[p]
    }
  })
  const raw = ({ at, count }: Entry) => bytes.subarray(at, at + count)
  const plain = (data: Uint8Array) => new TextDecoder().decode(data).split('\0')[0].trim()
  const round = (value: number) => String(Number(value.toFixed(2)))
  const show = (tag: number, entry: Entry): string => {
    if (tag >= 0x9c9b && tag <= 0x9c9f) return new TextDecoder('utf-16le').decode(raw(entry)).replace(/\0+$/, '')
    if (tag === 0x9286) {
      const data = raw(entry), code = plain(data.subarray(0, 8))
      return code === 'UNICODE' ? new TextDecoder(little ? 'utf-16le' : 'utf-16be').decode(data.subarray(8)).replace(/\0+$/, '').trim() : plain(data.subarray(8))
    }
    if (entry.type === 2) return plain(raw(entry))
    if (entry.type === 7) return entry.count <= 16 ? Array.from(raw(entry), b => b.toString(16).padStart(2, '0')).join(' ') : `${entry.count.toLocaleString()} bytes`
    const values = numbers(entry).filter(Number.isFinite), value = values[0]
    if (value === undefined) return ''
    switch (tag) {
      case 0x0112: return ORIENTATIONS[value] || String(value)
      case 0x0128: return value === 2 ? 'Pixels per inch' : value === 3 ? 'Pixels per centimetre' : 'None'
      case 0x829a: return value > 0 && value < .4 ? `1/${Math.round(1 / value)} s` : `${round(value)} s`
      case 0x829d: return `f/${round(value)}`
      case 0x9204: return `${value > 0 ? '+' : ''}${round(value)} EV`
      case 0x9209: return value & 1 ? 'Fired' : 'Did not fire'
      case 0x920a: case 0xa405: return `${round(value)} mm`
      case 0x8822: return ['Not defined', 'Manual', 'Automatic', 'Aperture priority', 'Shutter priority', 'Creative', 'Action', 'Portrait', 'Landscape'][value] ?? String(value)
      case 0x9207: return ['Unknown', 'Average', 'Center-weighted', 'Spot', 'Multi-spot', 'Pattern', 'Partial'][value] ?? String(value)
      case 0xa402: return ['Automatic', 'Manual', 'Auto bracket'][value] ?? String(value)
      case 0xa403: return value === 1 ? 'Manual' : 'Automatic'
      default: return values.map(round).join(', ')
    }
  }
  const rows: ExifRow[] = []
  const add = (entries: Map<number, Entry>, names: Record<number, string>) => {
    for (const [tag, entry] of entries) {
      const value = names[tag] ? show(tag, entry) : ''
      if (value) rows.push({ label: names[tag], value })
    }
  }
  if (base + 8 > bytes.length) return []
  const image = readIfd(view.getUint32(base + 4, little))
  const pointer = (tag: number) => { const entry = image.get(tag); return entry ? readIfd(numbers(entry)[0]) : new Map<number, Entry>() }
  const gps = pointer(0x8825)
  const coordinate = (tag: number) => {
    const entry = gps.get(tag), reference = gps.get(tag - 1)
    if (!entry || entry.count < 3) return undefined
    const [degrees, minutes, seconds] = numbers(entry)
    const value = degrees + (minutes || 0) / 60 + (seconds || 0) / 3600
    return Number.isFinite(value) ? (reference && /[SW]/i.test(plain(raw(reference))) ? -value : value) : undefined
  }
  const latitude = coordinate(2), longitude = coordinate(4)
  if (latitude !== undefined && longitude !== undefined) rows.push({ label: 'GPS location', value: `${latitude.toFixed(6)}, ${longitude.toFixed(6)}` })
  const altitude = gps.get(6)
  if (altitude) {
    const metres = numbers(altitude)[0], below = gps.get(5)
    if (Number.isFinite(metres)) rows.push({ label: 'GPS altitude', value: `${below && numbers(below)[0] === 1 ? '-' : ''}${round(metres)} m` })
  }
  add(image, IMAGE)
  add(pointer(0x8769), PHOTO)
  const time = gps.get(7)
  if (time) { rows.push({ label: GPS[7], value: numbers(time).map(n => String(Math.floor(n)).padStart(2, '0')).join(':') }); gps.delete(7) }
  add(gps, GPS)
  return rows
}
