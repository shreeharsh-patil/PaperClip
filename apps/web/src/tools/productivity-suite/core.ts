export type CourseRow = { name: string; credits: number; gradePoints: number }

export function calculateGpa(courses: CourseRow[]): { gpa: number; totalCredits: number } {
  const valid = courses.filter(c => Number.isFinite(c.credits) && c.credits > 0 && Number.isFinite(c.gradePoints) && c.gradePoints >= 0)
  const totalCredits = valid.reduce((sum, c) => sum + c.credits, 0)
  if (!totalCredits) return { gpa: 0, totalCredits: 0 }
  const weighted = valid.reduce((sum, c) => sum + c.credits * c.gradePoints, 0)
  return { gpa: Number((weighted / totalCredits).toPrecision(12)), totalCredits }
}

/** Reads a number typed into a field. Blank or malformed text is `null`, never a silent zero. */
export function readNumber(text: string): number | null {
  const value = Number(text)
  return text.trim() && Number.isFinite(value) ? value : null
}

/**
 * PPF interest is worked out monthly and credited once a year. A deposit made
 * by the 5th earns interest for that month, so month 1 earns 12/12 of a year.
 */
export function ppfMaturity(monthly: number, ratePercent: number, years: number) {
  const rate = ratePercent / 100
  let balance = 0
  for (let year = 0; year < years; year++) balance += balance * rate + monthly * 12 + monthly * rate * 78 / 12
  const invested = monthly * 12 * years
  return { invested, interest: balance - invested, maturity: balance }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const CRON_FIELDS = [
  { name: 'Minute', min: 0, max: 59 }, { name: 'Hour', min: 0, max: 23 }, { name: 'Day (month)', min: 1, max: 31 },
  { name: 'Month', min: 1, max: 12, words: MONTHS.map(month => month.slice(0, 3).toUpperCase()) }, { name: 'Weekday', min: 0, max: 7, words: DAYS.map(day => day.slice(0, 3).toUpperCase()) },
] as const
export type CronSchedule = { fields: string[]; sets: Set<number>[] }

export function parseCron(fields: string[]): CronSchedule {
  const sets = CRON_FIELDS.map((spec, i) => {
    const source = fields[i]?.trim() ?? ''
    const bad = (why: string): never => { throw new Error(`${spec.name}: ${why}`) }
    if (!source) bad('enter a value, or * for every one.')
    const words: readonly string[] = 'words' in spec ? spec.words : []
    const read = (text: string) => {
      const word = words.indexOf(text.toUpperCase())
      if (word >= 0) return word + (i === 3 ? 1 : 0)
      const value = /^\d{1,2}$/.test(text) ? Number(text) : bad(`“${text || source}” is not valid here.`)
      return value < spec.min || value > spec.max ? bad(`use values from ${spec.min} to ${spec.max}.`) : value
    }
    const values = new Set<number>()
    for (const part of source.split(',')) {
      const [range, stepText, extra] = part.split('/')
      const step = stepText === undefined ? 1 : /^\d{1,2}$/.test(stepText) && Number(stepText) > 0 ? Number(stepText) : bad(`“${part}” needs a step of 1 or more after the slash.`)
      if (extra !== undefined) bad(`“${part}” has too many slashes.`)
      const [from, to, more] = range === '*' ? [String(spec.min), String(i === 4 ? 6 : spec.max)] : range.split('-')
      if (more !== undefined) bad(`“${part}” is not a valid range.`)
      const start = read(from), end = to === undefined ? stepText === undefined ? start : spec.max : read(to)
      if (start > end) bad(`the range “${range}” runs backwards.`)
      for (let value = start; value <= end; value += step) values.add(i === 4 ? value % 7 : value)
    }
    return values
  })
  return { fields: fields.map(field => field.trim()), sets }
}

export function describeCron({ fields: [minute, hour, day, month, weekday], sets }: CronSchedule): string {
  const list = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
  const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b)
  const span = (set: Set<number>, name: (value: number) => string) => {
    const values = sorted(set)
    return values.length > 2 && values.at(-1)! - values[0] === values.length - 1 ? `${name(values[0])} to ${name(values.at(-1)!)}` : list(values.map(name))
  }
  const two = (value: number) => String(value).padStart(2, '0')
  const minutes = sorted(sets[0]), hours = sorted(sets[1])
  const step = (field: string) => /^\*\/(\d+)$/.exec(field)?.[1]
  let time: string
  if (minutes.length * hours.length <= 6) time = `At ${list(hours.flatMap(h => minutes.map(m => `${two(h)}:${two(m)}`)))}`
  else {
    const every = minutes.length === 60 ? 'Every minute' : step(minute) ? `Every ${step(minute)} minutes` : `At minute ${list(minutes.map(String))}`
    time = every + (hours.length === 24 ? minutes.length === 60 || step(minute) ? '' : ' of every hour' : step(hour) ? ` of every ${step(hour)}${step(hour) === '2' ? 'nd' : step(hour) === '3' ? 'rd' : 'th'} hour` : ` during hours ${span(sets[1], h => `${two(h)}:00`)}`)
  }
  const anyDay = day === '*', anyWeekday = weekday === '*' || sets[4].size === 7
  const days = anyDay && anyWeekday ? 'every day' : [anyDay ? '' : `on day ${span(sets[2], String)} of the month`, anyWeekday ? '' : `on ${span(sets[4], value => DAYS[value])}`].filter(Boolean).join(' or ')
  return `${time}, ${days}${month === '*' || sets[3].size === 12 ? '' : `, in ${span(sets[3], value => MONTHS[value - 1])}`}.`
}

/** The next run times in the clock of `from`. Empty when the date never occurs, such as 31 February. */
export function nextRuns({ fields, sets }: CronSchedule, from: Date, amount = 3): Date[] {
  const runs: Date[] = []
  const minutes = [...sets[0]].sort((a, b) => a - b), hours = [...sets[1]].sort((a, b) => a - b)
  const anyDay = fields[2].startsWith('*'), anyWeekday = fields[4].startsWith('*')
  for (let offset = 0; offset < 366 * 9 && runs.length < amount; offset++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset)
    if (!sets[3].has(day.getMonth() + 1)) continue
    const inMonth = sets[2].has(day.getDate()), inWeek = sets[4].has(day.getDay())
    // Cron runs when either day field matches, unless one of them starts with *.
    if (anyDay || anyWeekday ? !(inMonth && inWeek) : !(inMonth || inWeek)) continue
    for (const hour of hours) for (const minute of minutes) {
      const run = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute)
      if (run > from && run.getHours() === hour && runs.length < amount) runs.push(run)
    }
  }
  return runs
}

export function diffJsonObjects(left: unknown, right: unknown, prefix = '$'): { path: string; kind: 'added' | 'removed' | 'changed'; before?: string; after?: string }[] {
  const diffs: { path: string; kind: 'added' | 'removed' | 'changed'; before?: string; after?: string }[] = []
  if (Object.is(left, right)) return diffs
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null || Array.isArray(left) !== Array.isArray(right)) {
    diffs.push({ path: prefix, kind: 'changed', before: JSON.stringify(left), after: JSON.stringify(right) })
    return diffs
  }
  const lObj = left as Record<string, unknown>
  const rObj = right as Record<string, unknown>
  const keys = new Set([...Object.keys(lObj), ...Object.keys(rObj)])
  for (const key of keys) {
    const p = Array.isArray(left) ? `${prefix}[${key}]` : `${prefix}.${key}`
    if (!(key in lObj)) diffs.push({ path: p, kind: 'added', after: JSON.stringify(rObj[key]) })
    else if (!(key in rObj)) diffs.push({ path: p, kind: 'removed', before: JSON.stringify(lObj[key]) })
    else diffs.push(...diffJsonObjects(lObj[key], rObj[key], p))
  }
  return diffs
}

export function parseEnvToRecord(envText: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of envText.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '')
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

export function simulateColorVision(hex: string, mode: 'protanopia' | 'deuteranopia' | 'tritanopia' | 'achromatopsia'): string {
  const clean = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const matrices: Record<typeof mode, [number, number, number, number, number, number, number, number, number]> = {
    protanopia: [0.567, 0.433, 0, 0.558, 0.442, 0, 0, 0.242, 0.758],
    deuteranopia: [0.625, 0.375, 0, 0.7, 0.3, 0, 0, 0.3, 0.7],
    tritanopia: [0.95, 0.05, 0, 0, 0.433, 0.567, 0, 0.475, 0.525],
    achromatopsia: [0.299, 0.587, 0.114, 0.299, 0.587, 0.114, 0.299, 0.587, 0.114],
  }
  const m = matrices[mode]
  const nr = Math.min(255, Math.max(0, Math.round(r * m[0] + g * m[1] + b * m[2])))
  const ng = Math.min(255, Math.max(0, Math.round(r * m[3] + g * m[4] + b * m[5])))
  const nb = Math.min(255, Math.max(0, Math.round(r * m[6] + g * m[7] + b * m[8])))
  return '#' + [nr, ng, nb].map(v => v.toString(16).padStart(2, '0')).join('')
}

export const HTTP_STATUS_CODES: ReadonlyArray<[number, string, string]> = [
  [200, 'OK', 'Standard response for successful HTTP requests.'],
  [201, 'Created', 'Request succeeded and a new resource was created.'],
  [204, 'No Content', 'Request succeeded with no response body.'],
  [301, 'Moved Permanently', 'Permanent redirect to a new canonical URI.'],
  [302, 'Found', 'Temporary redirect to another URI.'],
  [304, 'Not Modified', 'Cached representation is still valid.'],
  [400, 'Bad Request', 'Malformed syntax or invalid request parameters.'],
  [401, 'Unauthorized', 'Authentication is required and has failed or not been provided.'],
  [403, 'Forbidden', 'Client is authenticated or known, but lacks permission.'],
  [404, 'Not Found', 'The requested resource could not be found.'],
  [405, 'Method Not Allowed', 'Request HTTP method is not supported for this endpoint.'],
  [409, 'Conflict', 'Request conflicts with current server resource state.'],
  [422, 'Unprocessable Content', 'Request is syntactically valid but semantically erroneous.'],
  [429, 'Too Many Requests', 'Rate limit exceeded for the current time window.'],
  [500, 'Internal Server Error', 'Unexpected condition prevented fulfilling the request.'],
  [502, 'Bad Gateway', 'Upstream server returned an invalid response.'],
  [503, 'Service Unavailable', 'Server is temporarily overloaded or down for maintenance.'],
  [504, 'Gateway Timeout', 'Upstream server failed to respond in time.'],
]

export const MIME_TYPES: ReadonlyArray<[string, string, string]> = [
  ['.pdf', 'application/pdf', 'Portable Document Format'],
  ['.png', 'image/png', 'Portable Network Graphics'],
  ['.jpg / .jpeg', 'image/jpeg', 'JPEG compressed raster image'],
  ['.webp', 'image/webp', 'WebP raster image'],
  ['.avif', 'image/avif', 'AV1 Image File Format'],
  ['.svg', 'image/svg+xml', 'Scalable Vector Graphics'],
  ['.json', 'application/json', 'JavaScript Object Notation'],
  ['.csv', 'text/csv', 'Comma-Separated Values'],
  ['.html', 'text/html', 'HyperText Markup Language'],
  ['.css', 'text/css', 'Cascading Style Sheets'],
  ['.js / .mjs', 'text/javascript', 'JavaScript / ES Module'],
  ['.wasm', 'application/wasm', 'WebAssembly binary'],
  ['.zip', 'application/zip', 'ZIP archive'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word Open XML document'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel Open XML workbook'],
  ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint Open XML presentation'],
  ['.wav', 'audio/wav', 'Waveform Audio File'],
  ['.mp3', 'audio/mpeg', 'MP3 audio stream'],
  ['.webm', 'video/webm', 'WebM media container'],
]
