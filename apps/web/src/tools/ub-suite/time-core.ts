// Civil-time helpers. Everything goes through IANA rules in Intl, never a fixed offset.
const DAY = 86_400_000
const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, '0')

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export function allZones(): string[] {
  const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo']
  return [...new Set(['UTC', localZone(), ...list])]
}

/** Parses the value of a datetime-local input into a "wall clock as if UTC" timestamp. */
export function parseWall(raw: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(raw.trim())
  if (!m) throw new Error('Choose a complete date and time.')
  const [y, mo, d, h, mi, s] = m.slice(1).map(x => Number(x ?? 0))
  const date = new Date(0)
  date.setUTCFullYear(y, mo - 1, d)
  date.setUTCHours(h, mi, s)
  if (y < 1 || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) throw new Error('This is not a valid calendar date and time.')
  return date.getTime()
}
export const wallText = (wall: number) => new Date(wall).toISOString().slice(0, 19)
/** The wall clock of `zone` at `instant`, encoded as if it were UTC. */
export function wallAt(instant: number, zone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-iso8601', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(instant).map(p => [p.type, Number(p.value)]))
  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  date.setUTCHours(parts.hour, parts.minute, parts.second)
  return date.getTime()
}
export const offsetAt = (instant: number, zone: string) => wallAt(instant, zone) - Math.floor(instant / 1000) * 1000
export function offsetText(ms: number): string {
  const seconds = Math.abs(ms) / 1000
  return `${ms < 0 ? '-' : '+'}${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${pad(seconds % 60)}` : ''}`
}

export type Resolution = { instant: number; kind: 'exact' | 'gap' | 'overlap'; later?: number }
/** Resolves a wall clock time in a zone, reporting DST gaps and repeated hours instead of hiding them. */
export function resolveWall(wall: number, zone: string): Resolution {
  const before = offsetAt(wall - DAY, zone), after = offsetAt(wall + DAY, zone)
  const matches = [...new Set([before, after])].map(offset => wall - offset).filter(t => wallAt(t, zone) === wall).sort((a, b) => a - b)
  if (matches.length > 1) return { instant: matches[0], kind: 'overlap', later: matches[1] }
  if (matches.length === 1) return { instant: matches[0], kind: 'exact' }
  return { instant: wall - before, kind: 'gap' }
}

/** ISO 8601 week data from a wall-as-UTC timestamp. */
export function isoWeek(wall: number) {
  const date = new Date(wall)
  const weekday = date.getUTCDay() || 7
  const midnight = Math.floor(wall / DAY) * DAY
  const monday = midnight - (weekday - 1) * DAY
  const year = new Date(monday + 3 * DAY).getUTCFullYear() // the year that owns the Thursday
  const start = (y: number) => { const jan4 = Date.UTC(y, 0, 4); return jan4 - ((new Date(jan4).getUTCDay() || 7) - 1) * DAY }
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1)
  const dayOfYear = Math.round((midnight - yearStart) / DAY) + 1
  return {
    year, weekday, monday, sunday: monday + 6 * DAY, dayOfYear,
    week: Math.round((monday - start(year)) / (7 * DAY)) + 1,
    weeksInYear: Math.round((start(year + 1) - start(year)) / (7 * DAY)),
    usWeek: Math.floor((dayOfYear - 1 + new Date(yearStart).getUTCDay()) / 7) + 1,
  }
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 365.2425 * DAY], ['month', 365.2425 * DAY / 12], ['week', 7 * DAY], ['day', DAY], ['hour', 3_600_000], ['minute', 60_000], ['second', 1000]]
export function relative(ms: number): string {
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const abs = Math.abs(ms)
  let i = UNITS.findIndex(([, size]) => abs >= size)
  if (i < 0) i = UNITS.length - 1
  let count = Math.round(ms / UNITS[i][1])
  // 59.7 minutes rounds to 60: report the next unit up rather than "60 minutes".
  if (i > 0 && Math.abs(count) * UNITS[i][1] >= UNITS[i - 1][1]) { i--; count = Math.sign(ms) }
  return format.format(count, UNITS[i][0])
}
export function breakdown(ms: number): string {
  const total = Math.floor(Math.abs(ms) / 1000)
  return `${Math.floor(total / 86400)}d ${Math.floor(total / 3600) % 24}h ${Math.floor(total / 60) % 60}m ${total % 60}s`
}

/** "1:30", "1:30:15", "90m", "1h 20m 5s" or plain seconds, to seconds. */
export function durationSeconds(raw: string, label: string): number {
  const text = raw.trim().toLowerCase()
  const clock = /^(\d{1,6}):([0-5]?\d)(?::([0-5]?\d))?$/.exec(text)
  if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0)
  const units = /^(?:(\d{1,6})\s*d)?\s*(?:(\d{1,7})\s*h)?\s*(?:(\d{1,8})\s*m(?:in)?)?\s*(?:(\d{1,9})\s*s)?$/.exec(text)
  if (text && units) return Number(units[1] ?? 0) * 86400 + Number(units[2] ?? 0) * 3600 + Number(units[3] ?? 0) * 60 + Number(units[4] ?? 0)
  throw new Error(`${label} should look like 1:30, 1:30:15 or 1h 30m 15s.`)
}
export const clockText = (seconds: number) => `${seconds < 0 ? '-' : ''}${pad(Math.floor(Math.abs(seconds) / 3600))}:${pad(Math.floor(Math.abs(seconds) / 60) % 60)}:${pad(Math.abs(seconds) % 60)}`
