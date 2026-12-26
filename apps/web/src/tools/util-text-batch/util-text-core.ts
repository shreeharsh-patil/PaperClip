// Pure local Utilities & Text tools
import { detectDelimiter, parseCsv } from '../data/data-core'

/** Parse a date-input value as a UTC calendar day so daylight saving never shifts it. */
function calendarDay(iso: string, message: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  const date = match ? new Date(`${iso}T00:00:00Z`) : undefined
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) throw new Error(message)
  return date
}
export function localIsoDate(date = new Date()) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Whole months are counted first, clamped to month ends (31 Jan + 1 month = 28/29 Feb); the rest is days. */
export function calcAge(birthIso: string, refDate = new Date()) {
  const birth = calendarDay(birthIso, 'Enter a valid birth date.')
  const today = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate())
  if (birth.getTime() > today) throw new Error('The birth date is in the future.')
  const anniversary = (months: number) => {
    const first = new Date(Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth() + months, 1))
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
    return first.getTime() + (Math.min(birth.getUTCDate(), last) - 1) * 86400_000
  }
  let total = (refDate.getFullYear() - birth.getUTCFullYear()) * 12 + refDate.getMonth() - birth.getUTCMonth()
  if (anniversary(total) > today) total--
  return {
    years: Math.floor(total / 12), months: total % 12,
    days: Math.round((today - anniversary(total)) / 86400_000),
    totalDays: Math.round((today - birth.getTime()) / 86400_000),
  }
}

export function addDaysToDate(startIso: string, deltaDays: number) {
  const d = calendarDay(startIso, 'Enter a valid starting date.')
  if (!Number.isInteger(deltaDays)) throw new Error('Enter a whole number of days.')
  d.setUTCDate(d.getUTCDate() + deltaDays)
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) throw new Error('The result is outside years 1 to 9999.')
  return {
    iso: d.toISOString().slice(0, 10),
    weekday: d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
  }
}

export function formatPace(minutes: number) {
  const seconds = Math.round(minutes * 60)
  const mm = Math.floor(seconds % 3600 / 60), ss = String(seconds % 60).padStart(2, '0')
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}
export const KM_PER_MILE = 1.609344

/** Multiples of the base unit, using exact legal definitions. */
export const STORAGE_UNITS: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 }
export const AREA_UNITS: Record<string, number> = { sqm: 1, sqkm: 1e6, sqft: 0.09290304, sqyd: 0.83612736, acre: 4046.8564224, hectare: 10000, sqmi: 2589988.110336 }
export const SPEED_UNITS: Record<string, number> = { ms: 1, kmh: 1 / 3.6, mph: 0.44704, knots: 1852 / 3600, mach: 340.294 }

/** Readable at any magnitude: grouped digits normally, scientific for extremes, never a rounded-to-zero result. */
export function formatQuantity(value: number) {
  if (!Number.isFinite(value)) throw new Error('Enter a number.')
  if (value !== 0 && (Math.abs(value) < 1e-6 || Math.abs(value) >= 1e15)) return String(Number(value.toPrecision(6)))
  return value.toLocaleString('en-US', { maximumSignificantDigits: Math.abs(value) >= 1e6 ? 15 : 8 })
}

export type TemperatureUnit = 'C' | 'F' | 'K' | 'R'
export function convertTemperature(value: number, unit: TemperatureUnit) {
  if (!Number.isFinite(value)) throw new Error('Enter a temperature.')
  const kelvin = unit === 'C' ? value + 273.15 : unit === 'F' ? (value + 459.67) * 5 / 9 : unit === 'R' ? value * 5 / 9 : value
  if (kelvin < -1e-9) throw new Error('That is below absolute zero (−273.15 °C).')
  return { C: kelvin - 273.15, F: kelvin * 9 / 5 - 459.67, K: Math.max(0, kelvin), R: Math.max(0, kelvin * 9 / 5) }
}

/** Unbiased integers in [min, max] by rejecting the uneven tail of the 32-bit range. */
export function randomIntegers(min: number, max: number, count: number, fill: (array: Uint32Array<ArrayBuffer>) => void = array => { crypto.getRandomValues(array) }) {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) throw new Error('Enter whole numbers for the minimum and maximum.')
  if (max < min) throw new Error('The maximum must not be smaller than the minimum.')
  const span = max - min + 1
  if (span > 2 ** 32) throw new Error('Choose a range of at most 4,294,967,296 values.')
  const limit = 2 ** 32 - 2 ** 32 % span
  const buffer = new Uint32Array(1)
  return Array.from({ length: count }, () => {
    do fill(buffer); while (buffer[0] >= limit)
    return min + buffer[0] % span
  })
}

export function calcBmi(weightKg: number, heightCm: number) {
  if (!(weightKg > 0 && heightCm > 0) || !Number.isFinite(weightKg / heightCm)) throw new Error('Height and weight must be positive.')
  const m = heightCm / 100
  const bmi = weightKg / (m * m)
  const category = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal weight' : bmi < 30 ? 'Overweight' : 'Obese'
  return { bmi, category, minHealthyKg: 18.5 * m * m, maxHealthyKg: 24.9 * m * m }
}

export function calcAspectRatio(width: number, height: number) {
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 1e7)) throw new Error('Enter whole pixel sizes from 1 to 10,000,000.')
  const w = width, h = height
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
  const g = gcd(w, h)
  return { ratio: `${w / g}:${h / g}`, decimal: +(w / h).toFixed(4) }
}

export function intToRoman(num: number): string {
  const n = num
  if (!Number.isInteger(n) || n < 1 || n > 3999) throw new Error('Enter an integer between 1 and 3999.')
  const map: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ]
  let rem = n, out = ''
  for (const [val, sym] of map) {
    while (rem >= val) { out += sym; rem -= val }
  }
  return out
}

export function romanToInt(roman: string): number {
  const s = roman.trim().toUpperCase()
  const vals: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  if (!/^[IVXLCDM]+$/.test(s)) throw new Error('Enter valid Roman numeral characters (I, V, X, L, C, D, M).')
  let total = 0
  for (let i = 0; i < s.length; i++) {
    const curr = vals[s[i]], next = vals[s[i + 1]] ?? 0
    total += curr < next ? -curr : curr
  }
  if (total > 3999 || intToRoman(total) !== s) throw new Error('This is not a standard Roman numeral (for example, 4 is IV, not IIII).')
  return total
}

const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-',
  '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-',
  '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
}
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]))

const MORSE_FOLD: Record<string, string> = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...' }
const morseLetters = (text: string) => Array.from(text.replace(/[’‘“”–—…]/g, char => MORSE_FOLD[char]).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase())

/** Characters with no International Morse code; these are left out of the encoded text. */
export const unsupportedMorse = (text: string) => [...new Set(morseLetters(text).filter(char => char.trim() && !MORSE[char]))]
export function textToMorse(text: string): string {
  return morseLetters(text).join('').split(/\s+/)
    .map(w => Array.from(w).map(ch => MORSE[ch] ?? '').filter(Boolean).join(' ')).filter(Boolean)
    .join(' / ')
}

/** Unknown symbols become � so a typo is visible instead of silently disappearing. */
export function morseToText(morse: string): string {
  return morse.replace(/[•·∙]/g, '.').replace(/[−–—_]/g, '-').trim().split(/\s*[/|]\s*|\s*\n\s*/).map(word =>
    word.trim().split(/\s+/).filter(Boolean).map(sym => MORSE_REV[sym] ?? '�').join('')
  ).join(' ')
}

const NATO: Record<string, string> = {
  A: 'Alpha', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel',
  I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa',
  Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray',
  Y: 'Yankee', Z: 'Zulu', '0': 'Zero', '1': 'One', '2': 'Two', '3': 'Three', '4': 'Four',
  '5': 'Five', '6': 'Six', '7': 'Seven', '8': 'Eight', '9': 'Nine',
}

export function toNatoPhonetic(text: string): string {
  return Array.from(text.toUpperCase()).map(ch => ch === ' ' ? '·' : ch === '\n' ? '/' : NATO[ch] ?? ch).join(' ')
}

export function caesarCipher(text: string, shift: number): string {
  const s = ((Math.trunc(shift) % 26) + 26) % 26
  return text.replace(/[a-zA-Z]/g, ch => {
    const base = ch <= 'Z' ? 65 : 97
    return String.fromCharCode(((ch.charCodeAt(0) - base + s) % 26) + base)
  })
}

export function csvToMarkdownTable(raw: string): string {
  const cell = (value: string) => value.trim().replace(/\\(?=\||$)/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, '<br>')
  const rows = parseCsv(raw, detectDelimiter(raw)).filter(row => row.some(value => value.trim())).map(row => row.map(cell))
  if (!rows.length) return ''
  const cols = Math.max(...rows.map(r => r.length))
  const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] ?? '')
  const header = pad(rows[0])
  const sep = header.map(() => '---')
  const body = rows.slice(1).map(pad)
  return [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map(r => `| ${r.join(' | ')} |`),
  ].join('\n')
}

const segments = (text: string, granularity: 'word' | 'sentence') =>
  typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity }).segment(text)] : null
export function analyzeReadingTime(text: string) {
  // Whitespace splitting counts a whole Chinese or Japanese paragraph as one word.
  const words = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u.test(text)
    ? segments(text, 'word')?.filter(part => part.isWordLike).length ?? 0
    : text.trim().split(/\s+/).filter(token => /[\p{L}\p{N}]/u.test(token)).length
  const sentences = words ? Math.max(1, segments(text, 'sentence')?.filter(part => /[\p{L}\p{N}]/u.test(part.segment)).length ?? (text.match(/[.!?]+(?=\s|$)/g) ?? []).length) : 0
  const label = (wordsPerMinute: number) => {
    const seconds = Math.ceil(words / wordsPerMinute * 60)
    return seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ''}`
  }
  return {
    words,
    sentences,
    readLabel: label(225),
    speakLabel: label(135),
    avgWordsPerSentence: sentences ? +(words / sentences).toFixed(1) : 0,
  }
}

export function sortList(source: string, order: 'az' | 'za' | 'num' | 'len') {
  const unique = [...new Set(source.split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean))]
  const natural = new Intl.Collator(undefined, { numeric: true })
  if (order === 'len') return unique.map(line => [line, Array.from(line).length] as const).sort((a, b) => a[1] - b[1]).map(([line]) => line)
  if (order === 'num') return unique.map(line => [line, Number.parseFloat(line.replace(/(?<=\d),(?=\d{3})/g, ''))] as const)
    .sort((a, b) => Number.isNaN(a[1]) || Number.isNaN(b[1]) ? Number(Number.isNaN(a[1])) - Number(Number.isNaN(b[1])) || natural.compare(a[0], b[0]) : a[1] - b[1] || natural.compare(a[0], b[0])).map(([line]) => line)
  return unique.sort((a, b) => a.localeCompare(b) * (order === 'za' ? -1 : 1))
}

export function generateLorem(paragraphs = 3): string {
  const bank = [
    'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.',
    'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.',
    'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.',
    'Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.',
    'Curabitur pretium tincidunt lacus. Nulla gravida orci a odio. Nullam varius, turpis et commodo pharetra, est eros bibendum elit.',
  ]
  const count = Math.max(1, Math.min(12, Math.floor(paragraphs)))
  return Array.from({ length: count }, (_, i) => `${bank[i % bank.length]} ${bank[(i + 1) % bank.length]}`).join('\n\n')
}
