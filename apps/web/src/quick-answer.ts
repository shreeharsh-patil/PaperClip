import { evaluateMathExpr } from './tools/ub-suite/math-eval'

export type QuickAnswer = { value: string; detail: string }

// Factors to the base unit of each kind (metre, gram, litre, byte, second, m/s).
const UNITS: Record<string, readonly [kind: string, factor: number, label: string]> = {}
const add = (kind: string, factor: number, label: string, ...names: string[]) => {
  for (const name of [label, ...names]) UNITS[name.toLowerCase()] = [kind, factor, label]
}
add('length', 0.001, 'mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres')
add('length', 0.01, 'cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres')
add('length', 1, 'm', 'meter', 'meters', 'metre', 'metres')
add('length', 1000, 'km', 'kilometer', 'kilometers', 'kilometre', 'kilometres')
add('length', 0.0254, 'in', 'inch', 'inches', '"')
add('length', 0.3048, 'ft', 'foot', 'feet')
add('length', 0.9144, 'yd', 'yard', 'yards')
add('length', 1609.344, 'mi', 'mile', 'miles')
add('mass', 0.001, 'mg', 'milligram', 'milligrams')
add('mass', 1, 'g', 'gram', 'grams')
add('mass', 1000, 'kg', 'kilogram', 'kilograms', 'kilo', 'kilos')
add('mass', 28.349523125, 'oz', 'ounce', 'ounces')
add('mass', 453.59237, 'lb', 'lbs', 'pound', 'pounds')
add('volume', 0.001, 'ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres')
add('volume', 1, 'l', 'liter', 'liters', 'litre', 'litres')
add('volume', 3.785411784, 'gal', 'gallon', 'gallons')
add('volume', 0.2365882365, 'cup', 'cups')
add('data', 1, 'B', 'byte', 'bytes')
add('data', 1e3, 'KB', 'kilobyte', 'kilobytes')
add('data', 1e6, 'MB', 'megabyte', 'megabytes')
add('data', 1e9, 'GB', 'gigabyte', 'gigabytes')
add('data', 1e12, 'TB', 'terabyte', 'terabytes')
add('data', 1024, 'KiB')
add('data', 1024 ** 2, 'MiB')
add('data', 1024 ** 3, 'GiB')
add('time', 1, 's', 'sec', 'second', 'seconds')
add('time', 60, 'min', 'minute', 'minutes')
add('time', 3600, 'h', 'hr', 'hour', 'hours')
add('time', 86400, 'days', 'day', 'd')
add('time', 604800, 'weeks', 'week')
add('speed', 1 / 3.6, 'km/h', 'kmh', 'kph')
add('speed', 0.44704, 'mph')
add('speed', 1, 'm/s')

const TEMPS: Record<string, 'C' | 'F' | 'K'> = {
  c: 'C', '°c': 'C', celsius: 'C', f: 'F', '°f': 'F', fahrenheit: 'F', k: 'K', kelvin: 'K',
}

const show = (n: number) => {
  if (n !== 0 && (Math.abs(n) >= 1e15 || Math.abs(n) < 1e-6)) return n.toExponential(6).replace(/\.?0+e/, 'e')
  return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 }).format(n)
}

function convert(text: string): QuickAnswer | null {
  const m = text.match(/^(-?[\d,]*\.?\d+)\s*([a-z°"/]+)\s+(?:to|in|as)\s+([a-z°"/]+)$/i)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  const a = m[2].toLowerCase()
  const b = m[3].toLowerCase()
  if (!Number.isFinite(n)) return null

  const ta = TEMPS[a]
  const tb = TEMPS[b]
  if (ta && tb) {
    const kelvin = ta === 'K' ? n : ta === 'C' ? n + 273.15 : (n - 32) / 1.8 + 273.15
    if (kelvin < 0) return null
    const out = tb === 'K' ? kelvin : tb === 'C' ? kelvin - 273.15 : (kelvin - 273.15) * 1.8 + 32
    const unit = (t: string) => t === 'K' ? 'K' : `°${t}`
    return { value: `${show(Math.round(out * 1e6) / 1e6)} ${unit(tb)}`, detail: `${show(n)} ${unit(ta)}` }
  }

  const ua = UNITS[a]
  const ub = UNITS[b]
  if (!ua || !ub || ua[0] !== ub[0]) return null
  return { value: `${show((n * ua[1]) / ub[1])} ${ub[2]}`, detail: `${show(n)} ${ua[2]}` }
}

function color(text: string): QuickAnswer | null {
  const m = text.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (!m) return null
  const hex = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]
  const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
  return { value: `rgb(${rgb.join(' ')})`, detail: `#${hex.toLowerCase()}` }
}

/** Answers sums, unit conversions and hex colours typed into search. */
export function quickAnswer(query: string): QuickAnswer | null {
  const text = query.trim()
  if (!text || text.length > 120) return null
  const direct = color(text) ?? convert(text)
  if (direct) return direct
  // Needs a digit and an operator or function call, so "pdf" and "2024" stay searches.
  const sum = text.replace(/=$/, '').replace(/×/g, '*').replace(/÷/g, '/')
  if (!/\d/.test(sum) || !/[+*/^%(]|\d\s*-\s*\d/.test(sum) || !/^[\w\s.,+\-*/^%()]+$/.test(sum)) return null
  try {
    return { value: show(evaluateMathExpr(sum)), detail: sum.trim() }
  } catch {
    return null
  }
}
