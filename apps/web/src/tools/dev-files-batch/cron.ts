// 5-field (Vixie/crontab) schedule parsing, description and next-run calculation.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
}
type Unit = 'minute' | 'hour' | 'day' | 'month' | 'weekday'
type Field = { values: number[]; all: boolean; star: boolean; step?: number }
export type CronSchedule = Record<Unit, Field>
const UNITS: { unit: Unit; label: string; min: number; max: number; names?: string[] }[] = [
  { unit: 'minute', label: 'Minute', min: 0, max: 59 },
  { unit: 'hour', label: 'Hour', min: 0, max: 23 },
  { unit: 'day', label: 'Day of month', min: 1, max: 31 },
  { unit: 'month', label: 'Month', min: 1, max: 12, names: MONTHS },
  { unit: 'weekday', label: 'Day of week', min: 0, max: 7, names: DAYS },
]

function parseField(text: string, { unit, label, min, max, names }: typeof UNITS[number]): Field {
  const values = new Set<number>()
  const number = (token: string) => {
    const named = names?.findIndex(name => name.slice(0, 3).toLowerCase() === token.toLowerCase()) ?? -1
    const value = named >= 0 ? named + (unit === 'month' ? 1 : 0) : /^\d{1,4}$/.test(token) ? Number(token) : NaN
    if (Number.isNaN(value)) throw new Error(`${label}: “${token}” is not a value cron understands.`)
    if (value < min || value > max) throw new Error(`${label} must be between ${min} and ${max}; got ${token}.`)
    return value
  }
  for (const part of text.split(',')) {
    const [range, stepText, extra] = part.split('/')
    if (!range || extra !== undefined || stepText === '') throw new Error(`${label}: “${part}” is incomplete.`)
    const step = stepText === undefined ? 1 : /^\d{1,4}$/.test(stepText) ? Number(stepText) : 0
    if (!step) throw new Error(`${label}: the step in “${part}” must be a whole number of 1 or more.`)
    let from = min, to = unit === 'weekday' ? 6 : max
    if (range !== '*') {
      const ends = range.split('-')
      if (ends.length > 2) throw new Error(`${label}: “${part}” is not a valid range.`)
      from = number(ends[0])
      to = ends.length === 2 ? number(ends[1]) : stepText === undefined ? from : to
      if (from > to) throw new Error(`${label}: the range “${range}” runs backwards. Split it into two ranges.`)
    }
    for (let value = from; value <= to; value += step) values.add(unit === 'weekday' ? value % 7 : value)
  }
  const total = unit === 'weekday' ? 7 : max - min + 1
  const step = /^\*\/(\d+)$/.exec(text)?.[1]
  return { values: [...values].sort((a, b) => a - b), all: values.size === total, star: text.startsWith('*'), step: step ? Number(step) : undefined }
}

export function parseCron(expression: string): CronSchedule {
  const text = expression.trim()
  if (/^@reboot$/i.test(text)) throw new Error('@reboot runs once when the machine starts. It has no time schedule.')
  const parts = (MACROS[text.toLowerCase()] ?? text).split(/\s+/)
  if (parts.length !== 5) throw new Error('Standard cron expressions must have 5 fields: minute hour day-of-month month day-of-week.')
  return Object.fromEntries(UNITS.map((unit, index) => [unit.unit, parseField(parts[index], unit)])) as CronSchedule
}

const join = (items: string[], word = 'and') => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`

function listValues(values: number[], name: (value: number) => string): string {
  const parts: string[] = []
  for (let i = 0; i < values.length; i++) {
    let end = i
    while (values[end + 1] === values[end] + 1) end++
    if (end - i >= 2) { parts.push(`${name(values[i])} through ${name(values[end])}`); i = end } else parts.push(name(values[i]))
  }
  return join(parts)
}

const pad = (value: number) => String(value).padStart(2, '0')
// A "*/n" step is only truly "every n" when n divides the range; otherwise the count restarts and the exact values matter.
const even = (field: Field, size: number) => field.step !== undefined && field.step > 1 && field.step < size && size % field.step === 0

function describe(schedule: CronSchedule): string {
  const { minute, hour, day, month, weekday } = schedule
  let time: string
  if (minute.values.length === 1 && !hour.all && hour.values.length <= 6 && !even(hour, 24)) time = `at ${join(hour.values.map(h => `${pad(h)}:${pad(minute.values[0])}`))}`
  else {
    const minutes = minute.all ? 'every minute' : even(minute, 60) ? `every ${minute.step} minutes` : `at minute ${listValues(minute.values, String)}`
    const contiguous = hour.values.length > 1 && hour.values[hour.values.length - 1] - hour.values[0] === hour.values.length - 1
    const hours = hour.all ? (minute.all || even(minute, 60) ? '' : 'of every hour')
      : even(hour, 24) ? `${minute.values.length === 1 ? 'of' : 'during'} every ${hour.step} hours, starting at midnight`
        : contiguous && minute.values.length > 1 ? `between ${pad(hour.values[0])}:00 and ${pad(hour.values[hour.values.length - 1])}:59`
          : `during ${hour.values.length === 1 ? 'hour' : 'hours'} ${listValues(hour.values, String)}`
    time = [minutes, hours].filter(Boolean).join(' ')
  }
  const days = day.all ? '' : `on day ${listValues(day.values, String)} of the month`
  const weekdays = weekday.all ? '' : `on ${listValues(weekday.values, value => DAYS[value])}`
  // Cron runs when EITHER day field matches, unless one of them starts with `*`.
  const either = !day.star && !weekday.star
  const when = either && (day.all || weekday.all) ? 'every day' : days && weekdays ? `${days}${either ? ', or ' : ', but only '}${weekdays}` : days || weekdays || 'every day'
  const months = month.all ? '' : `in ${listValues(month.values, value => MONTHS[value - 1])}`
  return `Runs ${[time, when, months].filter(Boolean).join(', ')}.`
}

export function explainCron(expression: string): { summary: string; fields: [string, string][] } {
  const schedule = parseCron(expression)
  const every: Record<Unit, string> = { minute: 'every minute', hour: 'every hour', day: 'every day', month: 'every month', weekday: 'every weekday' }
  const fields = UNITS.map(({ unit, label, min, max }): [string, string] => {
    const field = schedule[unit]
    const name = unit === 'month' ? (value: number) => MONTHS[value - 1] : unit === 'weekday' ? (value: number) => DAYS[value] : String
    return [`${label} (${min}–${unit === 'weekday' ? 6 : max})`, field.all ? unit === 'weekday' ? 'any day' : every[unit] : listValues(field.values, name)]
  })
  return { summary: describe(schedule), fields }
}

/** Next matching local times. Times skipped by a daylight-saving jump are left out. */
export function nextCronRuns(expression: string, from: Date, count = 5): Date[] {
  const { minute, hour, day, month, weekday } = parseCron(expression)
  const either = !day.star && !weekday.star
  const runs: Date[] = []
  for (let offset = 0; offset <= 366 * 9 && runs.length < count; offset++) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset)
    if (!month.values.includes(date.getMonth() + 1)) continue
    const onDay = day.values.includes(date.getDate()), onWeekday = weekday.values.includes(date.getDay())
    if (either ? !(onDay || onWeekday) : !(onDay && onWeekday)) continue
    for (const h of hour.values) for (const m of minute.values) {
      const run = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m)
      if (run > from && run.getHours() === h && runs.length < count) runs.push(run)
    }
  }
  return runs
}
